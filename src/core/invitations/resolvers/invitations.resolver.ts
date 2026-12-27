import type { Resolvers } from "@/generated/graphql/resolvers";
import { requireSession } from "../../identity";
import { membershipOf, membersMongo } from "../../members";
import { assertWritableWorkspace, workspacesMongo } from "../../workspaces";
import { invalidInvitation } from "../invitations.errors";
import { invitationHooks } from "../invitations.hooks";
import { recordInvitationAccept } from "../services";
import { audited, codeLimit, type Field, field, preview } from "./support";

export const invitationsResolvers = {
  Query: {
    invitations: field("Query", "invitations"),
    invitationPreview: (async (parent, args, ctx, info) => {
      await codeLimit(ctx);
      return preview(parent, args, ctx, info);
    }) as Field,
  },
  Mutation: {
    issueInvitation: audited("issueInvitation", "issue"),
    resendInvitation: audited("resendInvitation", "resend"),
    revokeInvitation: audited("revokeInvitation", "revoke"),
    acceptInvitation: (async (_parent, args, ctx) => {
      await codeLimit(ctx);
      const principal = requireSession(ctx);
      const { code } = args as { code: string };
      // A workspace that is not open refuses its codes, as its preview does.
      const accepted = await ctx.identity.invitations.accept(
        principal,
        code,
        async (scope) => {
          const open = await invitationHooks.describeScope(scope, ctx);
          if (!open) throw invalidInvitation();
          const core = workspacesMongo(ctx.tenancy.core);
          await assertWritableWorkspace(core, scope);
        },
      );
      const { scope } = accepted;
      // A person who was a member already keeps their role.
      const role = await membershipOf(membersMongo(ctx.tenancy.core))(
        scope,
        principal.accountId,
      );
      if (!role) throw new Error("accepted an invitation without joining");
      await recordInvitationAccept(ctx, accepted, {
        userId: principal.accountId,
      });
      return { scope, role };
    }) as Field,
  },
  JanusInvitationPage: {
    totalCount: field("JanusInvitationPage", "totalCount"),
  },
} as unknown as Resolvers;
