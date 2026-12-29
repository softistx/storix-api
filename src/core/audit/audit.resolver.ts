import { requireWorkspacePermission } from "@/core/access";
import { pictureVersionOfAccount } from "@/core/identity";
import type { Resolvers } from "@/generated/graphql/resolvers";
import { type AuditMongo, listEvents } from "./services";
import { view } from "./utils";

export const auditResolvers: Resolvers = {
  AuditActor: {
    pictureVersion: (actor, _, ctx) =>
      actor.type === "MEMBER" ? pictureVersionOfAccount(actor.id, ctx) : null,
  },
  Query: {
    auditEvents: async (_, { filter, first, after }, ctx) => {
      const { scope } = await requireWorkspacePermission(ctx, "audit:read");
      const page = await listEvents(
        (scope as { readonly mongo: unknown }).mongo as AuditMongo,
        {
          filter,
          first,
          after: after ?? null,
        },
      );
      return {
        nodes: page.items.map(view),
        pageInfo: {
          startCursor: after ?? null,
          endCursor: page.endCursor,
          hasNextPage: page.endCursor !== null,
          hasPreviousPage: typeof after === "string",
        },
      };
    },
  },
};
