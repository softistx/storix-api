import type { BindingDoc, ClientScope } from "@/core/clients";
import { acceptable, acceptList } from "@/core/shared/accept.rules";

// Scoped tokens (plan §3.7): what they are, and what ends or refuses one. Pure.

export const TOKEN_PREFIX = "stxt_";
export const TOKEN_MIN_TTL_S = 60;
export const TOKEN_MAX_TTL_S = 3600;
export const TOKEN_DEFAULT_TTL_S = 900;

export const tokenModes = ["READ", "UPLOAD"] as const;
export type TokenMode = (typeof tokenModes)[number];

// What a token holds in the store, under the hash of its random bits.
export interface TokenRecord {
  workspaceId: string;
  bindingId: string;
  folderId: string;
  mode: TokenMode;
  subject: string;
  origin: string;
  accept: string[];
  maxBytes: number | null;
  maxFiles: number | null;
  // The binding's `tokenEpoch` when it was minted.
  epoch: number;
  // Epoch milliseconds.
  expiresAt: number;
}

export type TokenBinding = Pick<
  BindingDoc,
  | "status"
  | "scopes"
  | "allowedOrigins"
  | "tokenEpoch"
  | "tokensEndedBefore"
  | "endedOrigins"
>;

export type BindingRefusal = "invalid" | "client-inactive" | "origin";

// Why the binding, as it is now, refuses a token presented from `origin`, or
// null. A binding written before tokens existed has none of the counters.
export function bindingRefusal(
  binding: TokenBinding | null,
  record: Pick<TokenRecord, "epoch" | "origin">,
  origin: string,
): BindingRefusal | null {
  if (binding?.status !== "ACTIVE") return "client-inactive";
  if (!binding.scopes.includes("TOKENS_MINT")) return "client-inactive";
  if (record.epoch < (binding.tokensEndedBefore ?? 0)) return "invalid";
  if (origin !== record.origin) return "origin";
  if (!binding.allowedOrigins.includes(origin)) return "origin";
  const cut = (binding.endedOrigins ?? []).some(
    (ended) => ended.origin === origin && record.epoch < ended.epoch,
  );
  return cut ? "invalid" : null;
}

export const modeAllows = (held: TokenMode, wanted: TokenMode): boolean =>
  held === "UPLOAD" || wanted === "READ";

export const isInside = (
  node: { id: string; ancestors: readonly string[] },
  folderId: string,
): boolean => node.id === folderId || node.ancestors.includes(folderId);

export interface BindingChanges {
  scopes?: readonly ClientScope[] | undefined;
  allowedOrigins?: readonly string[] | undefined;
  enabled?: boolean | undefined;
}

export interface TokenEnding {
  // What the binding's update writes, so that the end holds without the store.
  set: Pick<BindingDoc, "tokenEpoch" | "tokensEndedBefore" | "endedOrigins">;
  // The origins whose tokens end; undefined when all of them do.
  origins: string[] | undefined;
}

// What a change of a binding ends of its tokens, or null. Disabling the app
// and removing the scope end them all; removing an origin ends its own. Cuts
// older than the longest token are dropped.
export function tokenEnding(
  before: TokenBinding,
  changes: BindingChanges,
  now: Date,
): TokenEnding | null {
  const all =
    changes.enabled === false ||
    (before.scopes.includes("TOKENS_MINT") &&
      changes.scopes !== undefined &&
      !changes.scopes.includes("TOKENS_MINT"));
  const { allowedOrigins } = changes;
  const removed = allowedOrigins
    ? before.allowedOrigins.filter((o) => !allowedOrigins.includes(o))
    : [];
  if (!all && removed.length === 0) return null;
  const epoch = (before.tokenEpoch ?? 0) + 1;
  const oldest = now.getTime() - 2 * TOKEN_MAX_TTL_S * 1000;
  const kept = (before.endedOrigins ?? []).filter(
    (ended) => ended.at.getTime() > oldest && !removed.includes(ended.origin),
  );
  return {
    set: {
      tokenEpoch: epoch,
      tokensEndedBefore: all ? epoch : (before.tokensEndedBefore ?? 0),
      endedOrigins: [
        ...kept,
        ...removed.map((origin) => ({ origin, epoch, at: now })),
      ],
    },
    origins: all ? undefined : removed,
  };
}

// The limits of a token's uploads as stored, and the inputs that cannot be
// kept: an accept entry that is no content type, a size past what is exact.
export function tokenLimits(input: {
  accept?: readonly string[] | null | undefined;
  maxBytes?: number | null | undefined;
  maxFiles?: number | null | undefined;
}) {
  const accept = acceptList(input.accept);
  const maxBytes = input.maxBytes ?? null;
  const invalid = [
    ...(acceptable(accept) ? [] : ["accept"]),
    ...(maxBytes !== null && !Number.isSafeInteger(maxBytes)
      ? ["maxBytes"]
      : []),
  ];
  return {
    limits: { accept, maxBytes, maxFiles: input.maxFiles ?? null },
    invalid,
  };
}
