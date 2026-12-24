import { requireWorkspacePermission } from "@/core/access";
import { callerSeat } from "@/core/members";
import type { Resolvers } from "@/generated/graphql/resolvers";
import { sharedByMe, sharedCounts, sharedWithMe } from "./services";
import { nodePage } from "./utils";

// `sharedWithMe` and `sharedByMe`: the topmost shared nodes, one page, and how
// many each holds.
export const sharedQueries: Pick<
  NonNullable<Resolvers["Query"]>,
  "sharedWithMe" | "sharedByMe" | "sharedCounts"
> = {
  sharedWithMe: async (_, { filter, first, after }, ctx) => {
    const { principal, scope } = await requireWorkspacePermission(
      ctx,
      "nodes:read",
    );
    const who = await callerSeat(scope, principal.accountId);
    return nodePage(
      await sharedWithMe(scope.mongo, { who, filter, first, after }),
      after,
    );
  },
  sharedByMe: async (_, { filter, first, after }, ctx) => {
    const { principal, scope } = await requireWorkspacePermission(
      ctx,
      "nodes:read",
    );
    const who = await callerSeat(scope, principal.accountId);
    return nodePage(
      await sharedByMe(scope.mongo, { who, filter, first, after }),
      after,
    );
  },
  sharedCounts: async (_, { filter }, ctx) => {
    const { principal, scope } = await requireWorkspacePermission(
      ctx,
      "nodes:read",
    );
    const who = await callerSeat(scope, principal.accountId);
    return sharedCounts(scope.mongo, { who, filter });
  },
};
