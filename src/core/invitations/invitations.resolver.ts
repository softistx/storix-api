import type { Resolvers } from "@/generated/graphql/resolvers";
import { requireSession } from "../identity";
import { membershipOf, membersMongo } from "../members";
import { recordInvitationAccept } from "./services";
import {
  audited,
  codeLimit,
  type Field,
  field,
  type Previewed,
  preview,
} from "./utils";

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
    acceptInvitationAsViewer: (async (parent, args, ctx, info) => {
      await codeLimit(ctx);
      const principal = requireSession(ctx);
      const previewed = (await preview(parent, args, ctx, info)) as Previewed;
      const { code } = args as { code: string };
      const { scope } = await ctx.identity.invitations.accept(principal, code);
      // A person who was a member already keeps their role.
      const role = await membershipOf(membersMongo(ctx.tenancy.core))(
        scope,
        principal.accountId,
      );
      if (!role) throw new Error("accepted an invitation without joining");
      await recordInvitationAccept(ctx, previewed, {
        userId: principal.accountId,
      });
      return { scope, role };
    }) as Field,
    acceptInvitation: (async (parent, args, ctx, info) => {
      await codeLimit(ctx);
      // The preview gives the reason; a code that lapses or is spent between
      // it and janus's own accept still answers a bare `invalid`.
      const previewed = (await preview(parent, args, ctx, info)) as Previewed;
      const answer = await field("Mutation", "acceptInvitation")(
        parent,
        args,
        ctx,
        info,
      );
      await recordInvitationAccept(ctx, previewed, answer);
      return answer;
    }) as Field,
  },
  JanusInvitationPage: {
    totalCount: field("JanusInvitationPage", "totalCount"),
  },
  InvitationAcceptResult: {
    __resolveType: (result: { status: string }) =>
      result.status === "signedIn"
        ? "InvitationSignedIn"
        : result.status === "secondFactor"
          ? "InvitationSecondFactor"
          : "InvitationSignIn",
  },
} as unknown as Resolvers;
