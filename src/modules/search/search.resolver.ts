import { requireWorkspacePermission } from "@/core/access";
import { callerSeat } from "@/core/members";
import type { Resolvers } from "@/generated/graphql/resolvers";
import { nodesMongo } from "@/modules/nodes/public";
import { searchNodes } from "./search.service";

export const searchResolvers: Resolvers = {
  Query: {
    search: async (_parent, args, ctx) => {
      const { principal, scope } = await requireWorkspacePermission(
        ctx,
        "nodes:read",
      );
      const { filter } = args;
      return searchNodes(nodesMongo(scope.mongo), {
        query: args.query,
        families: filter?.families,
        tags: filter?.tags,
        folderId: filter?.folderId,
        ownership: filter?.ownership ?? null,
        modifiedFrom: filter?.modifiedFrom ?? null,
        modifiedTo: filter?.modifiedTo ?? null,
        first: args.first,
        after: args.after,
        who: await callerSeat(scope, principal.accountId),
      });
    },
  },
};
