import { scanJobId } from "@/queues/scan";
import type { FilesMongo } from "../models";
import type { ScansQueue } from "../rules";

// How many pending blobs one run queues per workspace.
export const SCAN_BATCH = 200;

// The held blobs still `PENDING` (a job Redis refused or lost, retries all
// spent): queued again, oldest first. A job still in the queue is not doubled.
export async function queuePendingScans(
  mongo: FilesMongo,
  queue: ScansQueue,
  workspaceId: string,
  batch = SCAN_BATCH,
): Promise<number> {
  const blobs = await mongo.db.blobs.raw
    .find(
      { scan: "PENDING", refs: { $gt: 0 } },
      { projection: { _id: 0, key: 1 }, limit: batch, sort: { _id: 1 } },
    )
    .toArray();
  for (const { key } of blobs) {
    const job = { workspaceId, key };
    await queue.add(job, { id: scanJobId(job) });
  }
  return blobs.length;
}
