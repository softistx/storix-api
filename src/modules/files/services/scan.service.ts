import { scanJobId } from "@/queues/scan";
import type { FilesMongo } from "../models";
import {
  BLOCKED_SCANS,
  type FileScan,
  mayOpenScanned,
  type ScansQueue,
} from "../rules";

// Keeps what the scanner said of an upload until `recordBlob` carries it to the
// blob. It throws when it cannot write: the upload then fails, so that a file
// never passes for one that was not scanned.
export async function rememberScan(
  mongo: FilesMongo,
  key: string,
  scan: FileScan,
): Promise<void> {
  const now = new Date();
  await mongo.db.uploadScans.raw.updateOne(
    { key },
    { $set: { scan, updatedAt: now }, $setOnInsert: { createdAt: now } },
    { upsert: true },
  );
}

// Whether the account (`null`: a link or a public token) may be given the bytes
// behind a key, a blob's or its crops'. A key no blob holds says nothing.
export async function mayOpenBlob(
  mongo: FilesMongo,
  key: string,
  accountId: string | null,
): Promise<boolean> {
  const blob = await mongo.db.blobs.raw.findOne(
    { $or: [{ key }, { crops: key }] },
    { projection: { _id: 0, scan: 1, uploadedBy: 1 } },
  );
  return !blob || mayOpenScanned(blob, accountId);
}

// The keys of the blobs nobody but their uploader may open, for the listings of
// visitors who are no account.
export async function blockedKeys(mongo: FilesMongo): Promise<string[]> {
  return mongo.db.blobs.raw.distinct("key", {
    scan: { $in: BLOCKED_SCANS },
  });
}

// What the scanner said of each of these keys; a key with no answer is absent.
export async function scansOf(
  mongo: FilesMongo,
  keys: readonly string[],
): Promise<Map<string, FileScan>> {
  const blobs = await mongo.db.blobs.raw
    .find(
      { key: { $in: [...keys] }, scan: { $exists: true } },
      { projection: { _id: 0, key: 1, scan: 1 } },
    )
    .toArray();
  return new Map(blobs.map((blob) => [blob.key, blob.scan as FileScan]));
}

// Queues the rescan of a blob recorded `PENDING`; any other blob is left alone.
// A queue that refuses is logged: the sweep's requeue adds it again.
export async function enqueueScan(
  mongo: FilesMongo,
  queue: ScansQueue | undefined,
  workspaceId: string,
  key: string,
): Promise<void> {
  if (!queue) return;
  try {
    const blob = await mongo.db.blobs.findFirst({ key });
    if (blob?.scan !== "PENDING") return;
    const job = { workspaceId, key };
    await queue.add(job, { id: scanJobId(job) });
  } catch (error) {
    console.error(
      `storix-api: could not queue the scan of ${key} in workspace ${workspaceId}: ${error instanceof Error ? error.message : error}`,
    );
  }
}
