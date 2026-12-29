import { actorOf } from "@softistx/alxia-operators";
import { pictureVersionOfAccount } from "@/core/identity";
import type { Resolvers } from "@/generated/graphql/resolvers";
import { requireAccountSession } from "../../access";
import {
  operatorAccountId,
  operatorOfEntry,
  operatorOfTarget,
  workspaceOfEntry,
} from "../data-loaders";
import {
  answered,
  requireFreshManager,
  requireOperator,
} from "../platform.resolver-support";
import {
  accountKeyOf,
  apiRoleOf,
  invitationView,
  logActorOf,
  logEntryView,
  operatorView,
  roleOfApi,
} from "../utils";

export const operatorsResolvers = {
  // Fields read on what a guarded operation answered.
  fields: {
    Operator: {
      isSelf: (operator, _, ctx) =>
        actorOf(operator) === logActorOf(requireAccountSession(ctx)),
      accountId: (operator, _, ctx) => operatorAccountId(operator, ctx),
      pictureVersion: async (operator, _, ctx) => {
        const accountId = await operatorAccountId(operator, ctx);
        return accountId === null
          ? null
          : pictureVersionOfAccount(accountId, ctx);
      },
    },
    PlatformLogEntry: {
      operator: (entry, _, ctx) => operatorOfEntry(entry, ctx),
      workspace: (entry, _, ctx) => workspaceOfEntry(entry, ctx),
    },
    PlatformLogTarget: {
      operator: (target, _, ctx) => operatorOfTarget(target, ctx),
    },
  },
  Query: {
    operatorRole: async (_, __, ctx) => {
      const principal = requireAccountSession(ctx);
      const role = await ctx.operators.roleOf(accountKeyOf(principal));
      return role === null ? null : apiRoleOf(role);
    },
    operators: async (_, __, ctx) => {
      await requireOperator(ctx, "view");
      return (await ctx.operators.list()).map(operatorView);
    },
    operatorInvitations: async (_, __, ctx) => {
      await requireOperator(ctx, "manage");
      return (await ctx.operators.pending()).map(invitationView);
    },
    platformLog: async (_, args, ctx) => {
      await requireOperator(ctx, "view");
      const page = await answered(() =>
        ctx.operators.log.page({
          ...(args.actor && { actor: args.actor }),
          ...(args.action && { action: args.action }),
          ...(args.tenantId && { tenantId: args.tenantId }),
          after: args.after ?? null,
          limit: args.limit,
        }),
      );
      return {
        items: page.items.map(logEntryView),
        nextCursor: page.nextCursor,
      };
    },
  },
  Mutation: {
    inviteOperator: async (_, { email, role }, ctx) => {
      const { account } = await requireFreshManager(ctx);
      return invitationView(
        await answered(() =>
          ctx.operators.invite(account, { email, role: roleOfApi(role) }),
        ),
      );
    },
    resendOperatorInvitation: async (_, { id }, ctx) => {
      const { account } = await requireFreshManager(ctx);
      return invitationView(
        await answered(() => ctx.operators.resend(account, id)),
      );
    },
    revokeOperatorInvitation: async (_, { id }, ctx) => {
      const { account } = await requireFreshManager(ctx);
      return answered(() => ctx.operators.revokeInvitation(account, id));
    },
    // The address is counted before anything is read: the token is a secret
    // someone could try to guess.
    acceptOperatorInvitation: async (_, { token }, ctx) => {
      await ctx.limits.invitationCode(ctx.ip);
      const principal = requireAccountSession(ctx);
      const { email, emailVerified, name } = principal;
      return operatorView(
        await answered(() =>
          ctx.operators.accept(token, {
            ...accountKeyOf(principal),
            email,
            emailVerified,
            name,
          }),
        ),
      );
    },
    changeOperatorRole: async (_, { id, role }, ctx) => {
      const { account } = await requireFreshManager(ctx);
      return operatorView(
        await answered(() =>
          ctx.operators.changeRole(account, id, roleOfApi(role)),
        ),
      );
    },
    revokeOperator: async (_, { id }, ctx) => {
      const { account } = await requireFreshManager(ctx);
      return answered(() => ctx.operators.revoke(account, id));
    },
  },
} satisfies Resolvers & { fields: Resolvers };
