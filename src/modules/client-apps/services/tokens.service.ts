import { tryObjectId } from "@softistx/mongo";
import {
  bindingById,
  originNotAllowed,
  tokenClientInactive,
  tokenInvalid,
} from "@/core/clients";
import { hashToken, newToken } from "@/core/shared/secrets.utils";
import { invalidInput } from "@/i18n/fail";
import { nodeNotFound, nodesMongo } from "@/modules/nodes/public";
import {
  bindingRefusal,
  TOKEN_DEFAULT_TTL_S,
  TOKEN_PREFIX,
  type TokenMode,
  type TokenRecord,
  tokenLimits,
} from "../tokens.rules";
import type { Scope } from "./client-apps.service";
import type { TokenStore } from "./token-store.service";

export interface NewToken {
  folderId: string;
  mode: TokenMode;
  ttlSeconds?: number | null | undefined;
  origin: string;
  subject: string;
  accept?: readonly string[] | null | undefined;
  maxBytes?: number | null | undefined;
  maxFiles?: number | null | undefined;
}

export interface MintedToken {
  token: string;
  expiresAt: Date;
  folderName: string;
  record: TokenRecord;
}

// A live folder of the app's own space, its root included.
async function ownFolder(scope: Scope, bindingId: string, folderId: string) {
  const _id = tryObjectId(folderId);
  const folder =
    _id &&
    (await nodesMongo(scope.mongo).db.nodes.findFirst({
      _id,
      type: "FOLDER",
      trashedAt: null,
      spaceId: bindingId,
    }));
  if (!folder) throw nodeNotFound();
  return folder;
}

// Why the app, as it is now, may not have a token of this record.
async function mintRefusal(scope: Scope, record: TokenRecord) {
  const binding = await bindingById(
    scope.core,
    scope.tenant.id,
    record.bindingId,
  );
  const reason = bindingRefusal(binding, record, record.origin);
  return { binding, reason };
}

// Mints a token of the app's own folder. The binding is read again once the
// token is stored: a revocation that ran in between either finds the token in
// its set or is seen here.
export async function mintToken(
  scope: Scope,
  tokens: TokenStore,
  bindingId: string,
  input: NewToken,
  now: Date = new Date(),
): Promise<MintedToken> {
  const binding = await bindingById(scope.core, scope.tenant.id, bindingId);
  if (!binding) throw tokenClientInactive();
  if (!binding.allowedOrigins.includes(input.origin)) throw originNotAllowed();
  const { limits, invalid } = tokenLimits(input);
  if (invalid.length > 0) {
    throw invalidInput(
      invalid.map((path) => ({ path, code: "validation.errors.invalid" })),
    );
  }
  const folder = await ownFolder(scope, bindingId, input.folderId);
  const ttlMs = (input.ttlSeconds ?? TOKEN_DEFAULT_TTL_S) * 1000;
  const record: TokenRecord = {
    workspaceId: scope.tenant.id,
    bindingId,
    folderId: folder._id.toHexString(),
    mode: input.mode,
    subject: input.subject,
    origin: input.origin,
    ...limits,
    epoch: binding.tokenEpoch ?? 0,
    expiresAt: now.getTime() + ttlMs,
  };
  const token = `${TOKEN_PREFIX}${newToken()}`;
  const hash = hashToken(token);
  await tokens.save(hash, record, ttlMs);
  const { reason } = await mintRefusal(scope, record);
  if (reason) {
    // Refused either way: a store that fails to drop it changes nothing.
    await tokens.drop(hash, bindingId).catch(() => {});
    throw reason === "client-inactive" ? tokenClientInactive() : tokenInvalid();
  }
  return {
    token,
    expiresAt: new Date(record.expiresAt),
    folderName: folder.name,
    record,
  };
}

// Ends one token of this app. An unknown token and another app's are not told
// apart: both answer null.
export async function revokeToken(
  tokens: TokenStore,
  bindingId: string,
  token: string,
): Promise<TokenRecord | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const hash = hashToken(token);
  const record = await tokens.find(hash);
  if (record?.bindingId !== bindingId) return null;
  await tokens.drop(hash, bindingId);
  return record;
}
