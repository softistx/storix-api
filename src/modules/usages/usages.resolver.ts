import { requireNodeAccess } from "@/core/access";
import { callerSeat } from "@/core/members";
import type { Resolvers } from "@/generated/graphql/resolvers";
import { invalidInput } from "@/i18n/fail";
import { usagesOf } from "./data-loaders";
import { usagesMongo } from "./models";
import { currentApps, listUsages, removeUsage, setUsage } from "./services";
import { writing } from "./usages.resolver-support";
import { recordUsage, usageView } from "./usages.utils";

export const usagesResolvers: Resolvers = {
  File: {
    usages: async (file, _, ctx) => (await usagesOf(file, ctx)).usages,
    usageCount: async (file, _, ctx) => (await usagesOf(file, ctx)).count,
  },
  Query: {
    usages: async (_, args, ctx) => {
      const { principal, scope } = await requireNodeAccess(ctx, "nodes:read");
      if (!ctx.client && !args.fileId) {
        throw invalidInput([
          { path: "fileId", code: "validation.errors.invalid" },
        ]);
      }
      const apps = ctx.client
        ? new Map([[ctx.client.bindingId, ctx.client.name]])
        : await currentApps(scope.core, scope.tenant.id);
      const page = await listUsages(usagesMongo(scope.mongo), {
        ...args,
        workspaceId: scope.tenant.id,
        apps: [...apps.keys()],
        who: await callerSeat(scope, principal.accountId),
        ownRows: Boolean(ctx.client),
      });
      return {
        usages: page.items.map((row) => usageView(row, apps)),
        pageInfo: {
          startCursor: null,
          endCursor: page.endCursor,
          hasNextPage: page.endCursor !== null,
          hasPreviousPage: typeof args.after === "string",
        },
      };
    },
  },
  Mutation: {
    setFileUsage: async (_, { input }, ctx) => {
      const { writer, apps, mongo, done } = await writing(ctx);
      const { usage, file, changed } = await setUsage(mongo, writer, input);
      if (changed) {
        await recordUsage(done, "file.usage.set", file, input);
      }
      return usageView(usage, apps);
    },
    removeFileUsage: async (_, { input }, ctx) => {
      const { writer, mongo, done } = await writing(ctx);
      const file = await removeUsage(mongo, writer, input);
      if (file) await recordUsage(done, "file.usage.remove", file, input);
      return file !== null;
    },
  },
};
