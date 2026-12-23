import { accepts } from "@/core/shared/accept.rules";
import { sniffable } from "@/core/storage";
import { keyUnknown } from "@/modules/files/public";
import { publicMongo } from "../models";
import { limitReached, unsupportedType } from "../public-surface.errors";
import { MAX_PENDING_KEYS } from "../public-surface.limits";
import type { Grant } from "./grant.service";

export async function usedBy(grant: Grant) {
  const spent = await publicMongo(grant.database).db.tokenUploads.raw.findOne({
    _id: grant.hash,
  } as never);
  return { files: spent?.files ?? 0, bytes: spent?.bytes ?? 0 };
}

// Ties a stored object to the token that sent it: no other token may add it.
export async function bindKey(grant: Grant, key: string): Promise<void> {
  await publicMongo(grant.database).db.tokenUploads.raw.updateOne(
    { _id: grant.hash } as never,
    {
      $setOnInsert: {
        files: 0,
        bytes: 0,
        expiresAt: new Date(grant.expiresAt),
      },
      $push: { keys: { $each: [key], $slice: -MAX_PENDING_KEYS } },
    } as never,
    { upsert: true },
  );
}

// A key of another token, or of none, is unknown, before anything else is said.
export async function ownKey(grant: Grant, key: string): Promise<void> {
  const held = await publicMongo(grant.database).db.tokenUploads.raw.findOne({
    _id: grant.hash,
    keys: key,
  } as never);
  if (!held) throw keyUnknown();
}

// Takes the file's place under the token's limits: the check, the count and the
// use of the key are one write inside the transaction that records the file, so
// concurrent adds cannot pass a limit and a failed one takes nothing.
export async function claimUpload(
  tx: unknown,
  grant: Grant,
  object: { key: string; size: number; mimeType: string },
): Promise<void> {
  if (!accepts(grant.accept, object.mimeType, sniffable)) {
    throw unsupportedType();
  }
  const within = (field: string, added: number, cap: number | null) => ({
    $lte: [{ $add: [`$${field}`, added] }, cap ?? Number.MAX_SAFE_INTEGER],
  });
  const session = (tx as { session?: unknown }).session;
  const { matchedCount } = await publicMongo(tx).db.tokenUploads.raw.updateOne(
    {
      _id: grant.hash,
      keys: object.key,
      $expr: {
        $and: [
          within("files", 1, grant.maxFiles),
          within("bytes", object.size, grant.maxBytes),
        ],
      },
    } as never,
    {
      $inc: { files: 1, bytes: object.size },
      $pull: { keys: object.key },
    } as never,
    session ? { session: session as never } : {},
  );
  if (matchedCount === 0) throw limitReached();
}
