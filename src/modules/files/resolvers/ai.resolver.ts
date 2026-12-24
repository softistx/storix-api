import { requireWorkspacePermission } from "@/core/access";
import {
  settingsOf,
  workspaceNotFound,
  workspacesMongo,
} from "@/core/workspaces";
import type { Resolvers } from "@/generated/graphql/resolvers";
import { insightOf } from "../data-loaders";
import { filesMongo } from "../models";
import { aiMonth } from "../services";
import { monthOf, nextMonthOf } from "../utils";

export const aiQueries: NonNullable<Resolvers["Query"]> = {
  workspaceAi: async (_, __, ctx) => {
    const { scope } = await requireWorkspacePermission(ctx, "workspace:manage");
    const settings = await settingsOf(
      workspacesMongo(ctx.tenancy.core),
      scope.tenant.id,
    );
    if (!settings) throw workspaceNotFound();
    const now = new Date();
    const month = await aiMonth(filesMongo(scope.mongo), monthOf(now));
    return {
      available: ctx.ai !== undefined,
      provider: ctx.ai?.provider ?? null,
      model: ctx.ai?.model ?? null,
      monthlyFiles: settings.aiMonthlyFiles,
      usedThisMonth: month.files,
      resetsAt: nextMonthOf(now),
      inputTokens: month.inputTokens,
      outputTokens: month.outputTokens,
    };
  },
};

export const fileAiResolvers: NonNullable<Resolvers["File"]> = {
  aiTags: async (file, _, ctx) => (await insightOf(file, ctx))?.tags ?? [],
  aiDescription: async (file, _, ctx) =>
    (await insightOf(file, ctx))?.description || null,
};
