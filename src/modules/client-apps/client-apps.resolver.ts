import { requireWorkspacePermission } from "@/core/access";
import type { Resolvers } from "@/generated/graphql/resolvers";
import type { Context } from "@/http/context";
import {
  createClientApp,
  listClientApps,
  revokeClientApp,
  updateClientApp,
} from "./services";
import { appNameOf, clientAppView, originsOf, recordClientApp } from "./utils";

// Every write is an admin's, on a fresh sign-in. The permission is asked first,
// so that a caller who may not manage apps learns nothing from the step-up.
async function managing(ctx: Context) {
  const guarded = await requireWorkspacePermission(ctx, "clients:manage");
  ctx.identity.assertFresh(guarded.principal);
  return guarded;
}

const doneBy = (
  ctx: Context,
  { principal, scope }: Awaited<ReturnType<typeof managing>>,
) => ({
  auditor: ctx.audit,
  workspaceId: scope.tenant.id,
  principal,
  ip: ctx.ip,
});

export const clientAppsResolvers: Resolvers = {
  Query: {
    clientApps: async (_, __, ctx) => {
      const { scope } = await requireWorkspacePermission(ctx, "clients:manage");
      return (await listClientApps(scope)).map(clientAppView);
    },
  },
  Mutation: {
    createClientApp: async (_, { input }, ctx) => {
      const guarded = await managing(ctx);
      const binding = await createClientApp(
        guarded.scope,
        {
          clientId: input.clientId,
          name: appNameOf(input.name),
          scopes: input.scopes,
          allowedOrigins: originsOf(input.allowedOrigins ?? []),
        },
        guarded.principal.accountId,
      );
      await recordClientApp(doneBy(ctx, guarded), "client-app.create", binding);
      return clientAppView(binding);
    },
    updateClientApp: async (_, { id, input }, ctx) => {
      const guarded = await managing(ctx);
      const binding = await updateClientApp(
        guarded.scope,
        {
          id,
          version: input.version,
          name:
            typeof input.name === "string" ? appNameOf(input.name) : undefined,
          scopes: input.scopes ?? undefined,
          allowedOrigins: input.allowedOrigins
            ? originsOf(input.allowedOrigins)
            : undefined,
          enabled: input.enabled ?? undefined,
        },
        guarded.principal.accountId,
      );
      await recordClientApp(doneBy(ctx, guarded), "client-app.update", binding);
      return clientAppView(binding);
    },
    revokeClientApp: async (_, { id }, ctx) => {
      const guarded = await managing(ctx);
      const binding = await revokeClientApp(
        guarded.scope,
        id,
        guarded.principal.accountId,
      );
      await recordClientApp(doneBy(ctx, guarded), "client-app.revoke", binding);
      return clientAppView(binding);
    },
  },
};
