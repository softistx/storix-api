import { ConflictError } from "@softistx/mongo";
import type { FilesMongo } from "../models";

// A key that a blob already holds, raised inside the transaction so that the
// node's own `ConflictError` (`name-taken`) is not mistaken for it.
export class KeyRecorded extends Error {}

// Records an uploaded object as a blob held `refs` times: 2 for a file or a
// version recorded with its node (the node and the version row each hold it).
// `KeyRecorded` when a blob already holds the key. The blob takes what the
// scan said of the upload, and `uploadedBy`, the account that uploaded it.
export async function recordBlob(
  tx: FilesMongo,
  key: string,
  object: { size: number; mimeType: string },
  refs = 2,
  uploadedBy?: string,
) {
  if (await tx.db.blobs.findFirst({ $or: [{ key }, { crops: key }] }))
    throw new KeyRecorded();
  const seen = await tx.db.uploadScans.findFirst({ key });
  try {
    await tx.db.blobs.create({
      key,
      size: object.size,
      mimeType: object.mimeType,
      refs,
      ...(seen && { scan: seen.scan }),
      ...(uploadedBy !== undefined && { uploadedBy }),
    });
  } catch (error) {
    // Two recorders of one key at once: the unique index settles it.
    if (error instanceof ConflictError) throw new KeyRecorded();
    throw error;
  }
  if (seen) await tx.db.uploadScans.deleteMany({ key });
}

// Lets go of `count` holds on a blob; the blob a last hold leaves is released
// (the sweep removes it and its object). Answers the refs left.
export async function releaseBlob(
  tx: FilesMongo,
  key: string,
  count = 1,
): Promise<number> {
  await tx.db.blobs.updateMany({ key }, { $inc: { refs: -count } });
  const blob = await tx.db.blobs.findFirst({ key });
  const left = blob?.refs ?? 0;
  if (blob && left === 0) {
    await tx.db.blobs.updateMany({ key, refs: 0 }, { releasedAt: new Date() });
  }
  return left;
}

// Lets go of several blobs' holds at once (`counts`: key to holds released),
// as `releaseBlob` does for one; the blobs a last hold leaves are released.
export async function releaseBlobs(
  tx: FilesMongo,
  counts: ReadonlyMap<string, number>,
): Promise<void> {
  for (const [key, count] of counts) await releaseBlob(tx, key, count);
}
