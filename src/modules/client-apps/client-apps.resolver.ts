import {
  requireAccountSession,
  requireWorkspacePermission,
} from "@/core/access";
import type { Resolvers } from "@/generated/graphql/resolvers";
import type { Context } from "@/http/context";
import { forbidden } from "@/i18n/fail";
import {
  createClientApp,
  listClientApps,
  mintToken,
  revokeClientApp,
  revokeToken,
  updateClientApp,
} from "./services";
import {
  appNameOf,
  clientAppView,
  originsOf,
  recordClientApp,
  recordToken,
} from "./utils";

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

// Scoped tokens are a client app's alone: a person is refused. The gate has
// already asked the client for TOKENS_MINT.
function appOf(ctx: Context) {
  if (!ctx.client) {
    requireAccountSession(ctx);
    throw forbidden();
  }
  return ctx.client;
}

const tokenDone = (ctx: Context, app: ReturnType<typeof appOf>) => ({
  auditor: ctx.audit,
  workspaceId: app.scope.tenant.id,
  principal: { accountId: app.accountId, name: app.name },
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
        ctx.tokens,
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
        ctx.tokens,
      );
      await recordClientApp(doneBy(ctx, guarded), "client-app.revoke", binding);
      return clientAppView(binding);
    },
    mintAccessToken: async (_, { input }, ctx) => {
      const app = appOf(ctx);
      const { token, expiresAt, record, folderName } = await mintToken(
        app.scope,
        ctx.tokens,
        app.bindingId,
        input,
      );
      await recordToken(tokenDone(ctx, app), "access.mint", record, folderName);
      return { token, expiresAt };
    },
    // Always true: what another app holds, or nothing at all, is not told.
    revokeAccessToken: async (_, { token }, ctx) => {
      const app = appOf(ctx);
      const record = await revokeToken(ctx.tokens, app.bindingId, token);
      if (record) {
        await recordToken(tokenDone(ctx, app), "access.revoke", record);
      }
      return true;
    },
  },
};
