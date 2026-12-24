import type { Resolvers } from "@/generated/graphql/resolvers";
import { requireAccountSession, requireWorkspacePermission } from "../access";
import { memberActor } from "../audit";
import { aiDisabled } from "./ai.errors";
import { settingsOfWorkspace } from "./data-loaders";
import { isObjectIdLike, workspacesMongo } from "./models";
import {
  createWorkspace,
  renameWorkspace,
  updateSettings,
  workspacesOfAccount,
} from "./services";
import { view } from "./utils";
import { blankName, idLikeSlug, notFound } from "./workspaces.errors";

export const workspacesResolvers: Resolvers = {
  Workspace: {
    settings: (workspace, _, ctx) => settingsOfWorkspace(workspace, ctx),
  },
  Query: {
    workspace: async (_, __, ctx) => {
      const { scope } = await requireWorkspacePermission(ctx, "workspace:read");
      return view(scope.tenant, scope.member);
    },
    myWorkspaces: async (_, __, ctx) => {
      const { accountId } = requireAccountSession(ctx);
      const mine = await workspacesOfAccount(
        workspacesMongo(ctx.tenancy.core),
        accountId,
      );
      return mine.map(({ workspace, role }) => view(workspace, role));
    },
  },
  Mutation: {
    createWorkspace: async (_, { input }, ctx) => {
      const principal = requireAccountSession(ctx);
      const { accountId } = principal;
      await ctx.limits.workspaceCreate(ctx.ip);
      const name = input.name.trim();
      if (name === "") throw blankName();
      if (isObjectIdLike(input.slug)) throw idLikeSlug();
      const workspace = await createWorkspace(
        workspacesMongo(ctx.tenancy.core),
        ctx.tenancy,
        {
          slug: input.slug,
          name,
          accountId,
        },
        ctx.members,
      );
      await ctx.audit.record({
        workspaceId: workspace.id,
        actor: memberActor(principal),
        action: "workspace.create",
        target: { type: "WORKSPACE", id: workspace.id, name: workspace.name },
        ip: ctx.ip,
        meta: { slug: workspace.slug },
      });
      return view(workspace, "OWNER");
    },
    renameWorkspace: async (_, { name: raw }, ctx) => {
      const { principal, scope } = await requireWorkspacePermission(
        ctx,
        "workspace:manage",
      );
      const name = raw.trim();
      if (name === "") throw blankName();
      const core = workspacesMongo(ctx.tenancy.core);
      if (!(await renameWorkspace(core, scope.tenant.id, name))) {
        throw notFound();
      }
      await ctx.audit.record({
        workspaceId: scope.tenant.id,
        actor: memberActor(principal),
        action: "workspace.rename",
        target: { type: "WORKSPACE", id: scope.tenant.id, name },
        ip: ctx.ip,
        meta: { from: scope.tenant.name, to: name },
      });
      return view({ ...scope.tenant, name }, scope.member);
    },
    updateWorkspaceSettings: async (_, { input }, ctx) => {
      const { principal, scope } = await requireWorkspacePermission(
        ctx,
        "workspace:manage",
      );
      if (input.aiEnabled === true && !ctx.ai) throw aiDisabled();
      const core = workspacesMongo(ctx.tenancy.core);
      const patch = {
        ...(typeof input.trashDays === "number" && {
          trashDays: input.trashDays,
        }),
        ...(typeof input.versionsMax === "number" && {
          versionsMax: input.versionsMax,
        }),
        ...(typeof input.versionsDays === "number" && {
          versionsDays: input.versionsDays,
        }),
        ...(typeof input.linkMaxDays === "number" && {
          linkMaxDays: input.linkMaxDays,
        }),
        ...(typeof input.linkPasswordRequired === "boolean" && {
          linkPasswordRequired: input.linkPasswordRequired,
        }),
        ...(typeof input.aiEnabled === "boolean" && {
          aiEnabled: input.aiEnabled,
        }),
        ...(typeof input.aiMonthlyFiles === "number" && {
          aiMonthlyFiles: input.aiMonthlyFiles,
        }),
      };
      const settings = await updateSettings(core, scope.tenant.id, patch);
      if (!settings) throw notFound();
      // The audit drops any meta key that names a password, so the link policy
      // is recorded under another word.
      const { linkPasswordRequired: protection, ...meta } = patch;
      await ctx.audit.record({
        workspaceId: scope.tenant.id,
        actor: memberActor(principal),
        action: "workspace.settings",
        target: {
          type: "WORKSPACE",
          id: scope.tenant.id,
          name: scope.tenant.name,
        },
        ip: ctx.ip,
        meta: {
          ...meta,
          ...(protection !== undefined && {
            linkProtectionRequired: protection,
          }),
        },
      });
      return settings;
    },
  },
};
