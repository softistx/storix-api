import type { RedisClient } from "bun";
import {
  createTokenStore,
  type TokenStore,
} from "@/modules/client-apps/public";
import {
  APPS,
  BIND,
  CHANGE,
  type ClientAppView,
  type clientsWorld,
  REVOKE,
} from "./client-apps.harness";

export const MINT = `mutation($input: MintAccessTokenInput!) { mintAccessToken(input: $input) { token expiresAt } }`;
export const REVOKE_TOKEN = `mutation($token: String!) { revokeAccessToken(token: $token) }`;

export const tokenInput = (
  folderId: string,
  extra: Record<string, unknown> = {},
) => ({
  input: {
    folderId,
    mode: "READ",
    origin: "https://a.example",
    subject: "visitor-1",
    ...extra,
  },
});

type Hook = (hash: string) => Promise<unknown>;

// A token store a spec can take down, or interrupt once around a `save`.
export function switchableTokens() {
  let real: TokenStore;
  const closed = createTokenStore(undefined);
  const hooks: { before?: Hook; after?: Hook } = {};
  const state = { down: false };
  const at = () => (state.down ? closed : real);
  const run = async (when: "before" | "after", hash: string) => {
    const hook = hooks[when];
    delete hooks[when];
    await hook?.(hash);
  };
  const facade: TokenStore = {
    save: async (hash, record, ttlMs) => {
      await run("before", hash);
      await at().save(hash, record, ttlMs);
      await run("after", hash);
    },
    find: (hash) => at().find(hash),
    drop: (hash, bindingId) => at().drop(hash, bindingId),
    dropAll: (bindingId, origins) => at().dropAll(bindingId, origins),
  };
  return Object.assign(state, {
    hooks,
    facade,
    inner: () => real,
    open: (client: RedisClient) => {
      real = createTokenStore(client);
      return facade;
    },
  });
}

type World = ReturnType<typeof clientsWorld>;
type Bound = Awaited<ReturnType<World["bound"]>>;

// Client apps that mint tokens, and what their admin does to them.
export function mintingClient(world: World) {
  const at = (a: Bound) => ({ workspace: a.workspace.id });
  const current = async (a: Bound) => {
    const listed = await world.ctx.w.send(a.workspace.owner, APPS, at(a));
    const apps = listed.data?.["clientApps"] as ClientAppView[];
    const found = apps.find((app) => app.id === a.app.id);
    if (!found) throw new Error("no such app");
    return found;
  };
  const change = async (a: Bound, changes: Record<string, unknown>) =>
    world.ctx.w.send(a.workspace.owner, CHANGE, {
      ...at(a),
      variables: {
        id: a.app.id,
        input: { version: (await current(a)).version, ...changes },
      },
    });
  const revokeApp = (a: Bound) =>
    world.ctx.w.send(a.workspace.owner, REVOKE, {
      ...at(a),
      variables: { id: a.app.id },
    });
  // An app with two allowed origins.
  const app = async (input: { scopes?: string[] } = {}): Promise<Bound> => {
    const workspace = await world.ctx.w.workspaceOf();
    const result = await world.ctx.w.send(workspace.owner, BIND, {
      workspace: workspace.id,
      variables: {
        input: {
          clientId: `app-${crypto.randomUUID()}`,
          name: "Shop",
          scopes: input.scopes ?? ["FILES_READ", "FILES_WRITE", "TOKENS_MINT"],
          allowedOrigins: ["https://a.example", "https://b.example"],
        },
      },
    });
    if (result.errors) throw new Error(JSON.stringify(result.errors));
    return {
      workspace,
      app: result.data?.["createClientApp"] as ClientAppView,
    };
  };
  const mint = (a: Bound, extra: Record<string, unknown> = {}) =>
    world.ask(
      a.app.clientId,
      a.workspace.id,
      MINT,
      tokenInput(a.app.rootFolderId, extra),
    );
  return { app, mint, change, revokeApp };
}
