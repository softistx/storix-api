import {
  ConflictError,
  OptimisticLockError,
  tryObjectId,
} from "@softistx/mongo";
import { ObjectId } from "mongodb";
import {
  alreadyBound,
  type BindingDoc,
  type ClientScope,
  clientAppConflict,
  clientAppNotFound,
  clientOwner,
  clientsMongo,
  MAX_BINDINGS,
  tooManyClientApps,
} from "@/core/clients";
import { type NodesMongo, nodesMongo } from "@/modules/nodes/public";
import { tokenEnding } from "../tokens.rules";
import type { TokenStore } from "./token-store.service";

// The two databases of the request: the bindings are in the core one, their
// folders in the workspace's.
export interface Scope {
  readonly core: unknown;
  readonly mongo: unknown;
  readonly tenant: { readonly id: string };
}

const bindings = (scope: Scope) => clientsMongo(scope.core).db.clientBindings;
const nodes = (scope: Scope): NodesMongo => nodesMongo(scope.mongo);

// The live ones first (at most `MAX_BINDINGS`), then the last revoked.
export async function listClientApps(scope: Scope): Promise<BindingDoc[]> {
  const workspaceId = scope.tenant.id;
  const sort = { grantedAt: -1, _id: -1 } as const;
  const [live, revoked] = await Promise.all([
    bindings(scope).findMany({
      filter: { workspaceId, revokedAt: null },
      sort,
      limit: MAX_BINDINGS,
    }),
    bindings(scope).findMany({
      filter: { workspaceId, revokedAt: { $ne: null } },
      sort,
      limit: 100,
    }),
  ]);
  return [...live, ...revoked];
}

export interface NewClientApp {
  clientId: string;
  name: string;
  scopes: readonly ClientScope[];
  allowedOrigins: string[];
}

// The first free place, or a refusal: the client is bound already, or every
// place is taken.
async function freeSlot(scope: Scope, clientId: string): Promise<number> {
  const live = await bindings(scope).findMany({
    filter: { workspaceId: scope.tenant.id, revokedAt: null },
  });
  if (live.some((binding) => binding.clientId === clientId)) {
    throw alreadyBound();
  }
  const taken = new Set(live.map((binding) => binding.slot));
  for (let slot = 0; slot < MAX_BINDINGS; slot++) {
    if (!taken.has(slot)) return slot;
  }
  throw tooManyClientApps();
}

// Takes a place for the binding. Two writers may pick the same one: the unique
// index refuses the second, which looks again.
async function insertBinding(
  scope: Scope,
  doc: NewClientApp & { _id: ObjectId; rootFolderId: string },
  actorId: string,
): Promise<BindingDoc> {
  for (let attempt = 0; attempt < MAX_BINDINGS; attempt++) {
    const slot = await freeSlot(scope, doc.clientId);
    try {
      return await bindings(scope)
        .as(actorId)
        .create({
          ...doc,
          scopes: [...new Set(doc.scopes)],
          workspaceId: scope.tenant.id,
          slot,
          grantedBy: actorId,
          grantedAt: new Date(),
        });
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
    }
  }
  throw clientAppConflict();
}

// Binds a client and makes the root of its app space: a tree of its own, which
// no member owns. The folder is removed again when the binding is refused.
export async function createClientApp(
  scope: Scope,
  input: NewClientApp,
  actorId: string,
): Promise<BindingDoc> {
  await freeSlot(scope, input.clientId);
  const bindingId = new ObjectId();
  const root = await nodes(scope)
    .db.nodes.as(actorId)
    .create({
      type: "FOLDER",
      name: input.name,
      parentId: null,
      ancestors: [],
      ownerId: clientOwner(bindingId.toHexString()),
      spaceId: bindingId.toHexString(),
    });
  try {
    return await insertBinding(
      scope,
      { ...input, _id: bindingId, rootFolderId: root._id.toHexString() },
      actorId,
    );
  } catch (error) {
    await nodes(scope).db.nodes.raw.deleteOne({ _id: root._id });
    throw error;
  }
}

// The workspace's binding that is not revoked, or 404.
async function liveById(scope: Scope, id: string): Promise<BindingDoc> {
  const _id = tryObjectId(id);
  const found =
    _id &&
    (await bindings(scope).findFirst({
      _id,
      workspaceId: scope.tenant.id,
      revokedAt: null,
    }));
  if (!found) throw clientAppNotFound();
  return found;
}

export interface ClientAppChanges {
  id: string;
  version: number;
  name?: string | undefined;
  scopes?: readonly ClientScope[] | undefined;
  allowedOrigins?: string[] | undefined;
  enabled?: boolean | undefined;
}

// The database has already ended them, whatever the store answers: the records
// are removed so that they do not wait out their ttl.
const forgetTokens = (
  tokens: TokenStore,
  bindingId: string,
  origins?: readonly string[],
) => tokens.dropAll(bindingId, origins).catch(() => {});

export async function updateClientApp(
  scope: Scope,
  input: ClientAppChanges,
  actorId: string,
  tokens: TokenStore,
): Promise<BindingDoc> {
  const before = await liveById(scope, input.id);
  // What the change ends is computed from `before`: it must be the version read.
  if (before.version !== input.version) throw clientAppConflict();
  const ending = tokenEnding(before, input, new Date());
  let after: BindingDoc | null | undefined;
  try {
    after = await bindings(scope)
      .as(actorId)
      .update(before._id, {
        version: input.version,
        ...ending?.set,
        ...(input.name !== undefined && { name: input.name }),
        ...(input.scopes && { scopes: [...new Set(input.scopes)] }),
        ...(input.allowedOrigins && { allowedOrigins: input.allowedOrigins }),
        ...(input.enabled !== undefined && {
          status: input.enabled ? "ACTIVE" : "DISABLED",
        }),
      });
  } catch (error) {
    if (error instanceof OptimisticLockError) throw clientAppConflict();
    throw error;
  }
  if (!after) throw clientAppNotFound();
  if (ending) await forgetTokens(tokens, after.id, ending.origins);
  const root = tryObjectId(after.rootFolderId);
  if (root && after.name !== before.name) {
    await nodes(scope)
      .db.nodes.as(actorId)
      .updateMany({ _id: root }, { $set: { name: after.name } });
  }
  return after;
}

// Final: the client is refused from its next request, its files stay, and the
// client may be bound again as a new app.
export async function revokeClientApp(
  scope: Scope,
  id: string,
  actorId: string,
  tokens: TokenStore,
): Promise<BindingDoc> {
  const before = await liveById(scope, id);
  const after = await bindings(scope).as(actorId).update(before._id, {
    status: "REVOKED",
    revokedBy: actorId,
    revokedAt: new Date(),
  });
  if (!after) throw clientAppNotFound();
  await forgetTokens(tokens, after.id);
  return after;
}
