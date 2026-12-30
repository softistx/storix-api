import { extractionJobId } from "@/queues/extraction";
import type { FilesMongo } from "../models";
import {
  BLOCKED_SCANS,
  type ExtractionQueue,
  PDF_MIME_TYPE,
  TEXT_MIME_TYPES,
  UNREAD_TEXT_TYPES,
} from "../rules";

// How many unread blobs one run queues per workspace.
export const EXTRACTION_BATCH = 200;

// The backfill: the held blobs of a readable type that no extraction marked
// read (files recorded before it existed, a job Redis refused, a PDF met
// before its reader). Only those are visited (`blobs_text`), oldest first, so
// each run takes up where the last one's jobs stopped.
export async function queueUnreadTexts(
  mongo: FilesMongo,
  queue: ExtractionQueue,
  workspaceId: string,
  batch = EXTRACTION_BATCH,
): Promise<number> {
  const blobs = await mongo.db.blobs.raw
    .find(
      {
        // Matches a missing field too, and keeps the index bounds tight.
        textAt: null as never,
        refs: { $gt: 0 },
        scan: { $nin: BLOCKED_SCANS },
        $or: [
          { mimeType: { $in: [...TEXT_MIME_TYPES, PDF_MIME_TYPE] } },
          { mimeType: { $regex: /^text\//, $nin: [...UNREAD_TEXT_TYPES] } },
        ],
      },
      { projection: { _id: 0, key: 1 }, limit: batch, sort: { _id: 1 } },
    )
    .toArray();
  for (const { key } of blobs) {
    const job = { workspaceId, key };
    await queue.add(job, { id: extractionJobId(job) });
  }
  return blobs.length;
}
