import type { Resolvers } from "@/generated/graphql/resolvers";
import { blankName, idLikeSlug, isObjectIdLike } from "../../workspaces";
import {
  answered,
  platformWorkspaces,
  requireOperator,
} from "../platform.resolver-support";

export const platformWorkspacesResolvers: Resolvers = {
  Query: {
    platformWorkspaces: async (_, { filter, first, after }, ctx) => {
      const service = await platformWorkspaces(ctx, "view");
      const page = await answered(() =>
        service.list({
          filter: filter ?? {},
          first,
          after: after ?? null,
        }),
      );
      return {
        nodes: page.nodes,
        totalCount: await page.totalCount(),
        pageInfo: {
          startCursor: after ?? null,
          endCursor: page.endCursor,
          hasNextPage: page.endCursor !== null,
          hasPreviousPage: typeof after === "string",
        },
      };
    },
    platformWorkspace: async (_, { id }, ctx) =>
      (await platformWorkspaces(ctx, "view")).get(id),
  },
  Mutation: {
    createPlatformWorkspace: async (_, { input }, ctx) => {
      await requireOperator(ctx, "tenants");
      const name = input.name.trim();
      if (name === "") throw blankName();
      if (isObjectIdLike(input.slug)) throw idLikeSlug();
      const service = await platformWorkspaces(ctx, "tenants");
      return service.create(
        {
          accounts: ctx.identity.accounts,
          provisioner: ctx.tenancy,
          wiring: ctx.members,
        },
        { slug: input.slug, name, ownerEmail: input.ownerEmail },
      );
    },
    suspendWorkspace: async (_, { id }, ctx) =>
      (await platformWorkspaces(ctx, "tenants")).suspend(id),
    restoreWorkspace: async (_, { id }, ctx) =>
      (await platformWorkspaces(ctx, "tenants")).restore(id),
    setWorkspacePlan: async (_, { id, plan }, ctx) =>
      (await platformWorkspaces(ctx, "tenants")).setPlan(id, plan),
    setWorkspaceQuota: async (_, { id, quotaBytes }, ctx) =>
      (await platformWorkspaces(ctx, "tenants")).setQuota(id, quotaBytes),
  },
};
