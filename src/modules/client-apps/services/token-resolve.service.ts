import { tryObjectId } from "@softistx/mongo";
import {
  bindingById,
  tokenClientInactive,
  tokenInvalid,
  tokenOutsideFolder,
  tokenWrongMode,
  tokenWrongOrigin,
} from "@/core/clients";
import { hashToken } from "@/core/shared/secrets.utils";
import { assertWritableWorkspace, workspacesMongo } from "@/core/workspaces";
import { nodesMongo } from "@/modules/nodes/public";
import {
  bindingRefusal,
  isInside,
  modeAllows,
  TOKEN_PREFIX,
  type TokenMode,
  type TokenRecord,
} from "../tokens.rules";
import type { TokenStore } from "./token-store.service";

export interface TokenDeps {
  core: unknown;
  databaseOf: (workspaceId: string) => Promise<unknown>;
  tokens: TokenStore;
}

export interface PresentedToken {
  token: string;
  // The request's `Origin` header ("" when it has none).
  origin: string;
  // What the request wants to do.
  mode: TokenMode;
  // The node it wants to do it on; the token's folder when left out.
  nodeId?: string | undefined;
}

const refusals = {
  invalid: tokenInvalid,
  origin: tokenWrongOrigin,
  "client-inactive": tokenClientInactive,
} as const;

// The record of a presented token that the app still honours. The binding is
// read every time, never cached: a revocation takes effect at once.
async function heldToken(
  deps: TokenDeps,
  presented: PresentedToken,
  now: Date,
): Promise<TokenRecord> {
  if (!presented.token.startsWith(TOKEN_PREFIX)) throw tokenInvalid();
  const record = await deps.tokens.find(hashToken(presented.token));
  if (!record || record.expiresAt <= now.getTime()) throw tokenInvalid();
  const binding = await bindingById(
    deps.core,
    record.workspaceId,
    record.bindingId,
  );
  const reason = bindingRefusal(binding, record, presented.origin);
  if (reason) throw refusals[reason]();
  return record;
}

// The target node, when it and the token's folder are live and it is inside
// that folder of the app's space.
async function targetNode(
  deps: TokenDeps,
  record: TokenRecord,
  nodeId: string,
) {
  const { db } = nodesMongo(await deps.databaseOf(record.workspaceId));
  const live = { trashedAt: null, spaceId: record.bindingId };
  const folderId = tryObjectId(record.folderId);
  const id = tryObjectId(nodeId);
  if (!folderId || !id) throw tokenOutsideFolder();
  const [folder, node] = await Promise.all([
    db.nodes.findFirst({ ...live, _id: folderId, type: "FOLDER" }),
    db.nodes.findFirst({ ...live, _id: id }),
  ]);
  const at = node && {
    id: node._id.toHexString(),
    ancestors: node.ancestors.map((ancestor) => ancestor.toHexString()),
  };
  if (!folder || !node || !at || !isInside(at, record.folderId)) {
    throw tokenOutsideFolder();
  }
  return node;
}

// Resolves a token presented to the public surface against the request's
// origin, the wanted mode and the target node. Each refusal has its own code
// (`tokens.errors.*`); a store that does not answer refuses (503).
export async function resolveToken(
  deps: TokenDeps,
  presented: PresentedToken,
  now: Date = new Date(),
) {
  const record = await heldToken(deps, presented, now);
  if (!modeAllows(record.mode, presented.mode)) throw tokenWrongMode();
  const node = await targetNode(
    deps,
    record,
    presented.nodeId ?? record.folderId,
  );
  // Last: a suspended workspace is read-only.
  if (presented.mode !== "READ") {
    const core = workspacesMongo(deps.core as never);
    await assertWritableWorkspace(core, record.workspaceId);
  }
  return { ...record, node };
}

export type ResolvedToken = Awaited<ReturnType<typeof resolveToken>>;
