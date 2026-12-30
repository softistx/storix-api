import {
  isMediaKey,
  type MediaBucket,
  mediaPlace,
} from "@softistx/alxia-media";
import { ImageError } from "@softistx/image";
import { type Handler, JobError } from "@softistx/redis";
import { FILES_MAX_BYTES } from "@/core/storage";
import { type extractionJob, parseExtractionJobId } from "@/queues/extraction";
import type { FilesMongo } from "../models";
import {
  type AiAnnounce,
  isBlockedScan,
  MAX_TEXT_BYTES,
  type PdfText,
  textKindOf,
} from "../rules";
import {
  type Extracted,
  NOTHING,
  readHead,
  TEXT_READ_BYTES,
  textOf,
  textResult,
} from "../utils";

export interface ExtractionWorkDeps {
  bucket: MediaBucket;
  mongoOf: (workspaceId: string) => Promise<FilesMongo>;
  pdfText: PdfText;
  // Told of a PDF with no text of its own; absent without an AI provider.
  announce?: AiAnnounce;
}

class OriginalMissing extends Error {}

// Writes the blob's row, and marks the blob read: the backfill skips it. A
// blob the sweep removed meanwhile keeps no row.
async function saveText(
  mongo: FilesMongo,
  key: string,
  result: Extracted | { status: "failed"; text: ""; truncated: false },
): Promise<void> {
  const now = new Date();
  await mongo.db.fileTexts.raw.updateOne(
    { key },
    {
      $set: { ...result, updatedAt: now },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true },
  );
  const marked = await mongo.db.blobs.raw.updateOne(
    { key },
    { $set: { textAt: now } },
  );
  if (marked.matchedCount === 0)
    await mongo.db.fileTexts.raw.deleteOne({ key });
}

// The text of one stored object. A text file is read up to the cap; a PDF
// larger than a file may be is not loaded.
async function extract(
  deps: ExtractionWorkDeps,
  workspaceId: string,
  blob: { key: string; size: number; mimeType: string },
): Promise<Extracted | null> {
  const kind = textKindOf(blob.mimeType);
  if (!kind) return null;
  if (kind === "pdf" && blob.size > FILES_MAX_BYTES) return NOTHING;
  const place = mediaPlace("files", `workspaces/${workspaceId}`);
  const opened = await deps.bucket.open({ key: place(blob.key) });
  if (!opened) throw new OriginalMissing(`the original of ${blob.key} is gone`);
  const max = kind === "pdf" ? FILES_MAX_BYTES : TEXT_READ_BYTES;
  const head = await readHead(opened.stream, max);
  if (kind === "text") return textOf(head.bytes, head.complete);
  if (!head.complete) return NOTHING;
  const read = await deps.pdfText(head.bytes, { maxBytes: MAX_TEXT_BYTES });
  return textResult(read.text, read.truncated);
}

// A job that never got to write its own failure (a lost lease, a timeout).
// The nodes, their status and their previews are left alone.
export async function markExtractionFailed(
  deps: Pick<ExtractionWorkDeps, "mongoOf">,
  jobId: string,
) {
  const job = parseExtractionJobId(jobId);
  if (!job) return;
  const mongo = await deps.mongoOf(job.workspaceId);
  if (await mongo.db.fileTexts.findFirst({ key: job.key })) return;
  await saveText(mongo, job.key, {
    status: "failed",
    text: "",
    truncated: false,
  });
}

export function extractionHandler(
  deps: ExtractionWorkDeps,
): Handler<typeof extractionJob> {
  return async ({ data, attempt, attempts }) => {
    const { workspaceId, key } = data;
    const mongo = await deps.mongoOf(workspaceId);
    const blob = await mongo.db.blobs.findFirst({ key });
    // Nothing is read of a file that is not scanned yet, or is infected.
    if (!blob || isBlockedScan(blob.scan) || !isMediaKey(key)) return;
    const done = await mongo.db.fileTexts.findFirst({ key });
    if (done && done.status !== "failed") {
      await mongo.db.blobs.raw.updateOne(
        { key },
        { $set: { textAt: new Date() } },
      );
      return;
    }
    try {
      const result = await extract(deps, workspaceId, blob);
      if (result) await saveText(mongo, key, result);
      if (result?.status === "none" && textKindOf(blob.mimeType) === "pdf") {
        await deps.announce?.(workspaceId, key);
      }
    } catch (error) {
      // A damaged or protected PDF reads no better a second time.
      const permanent =
        error instanceof OriginalMissing || error instanceof ImageError;
      if (permanent || attempt >= attempts)
        await saveText(mongo, key, {
          status: "failed",
          text: "",
          truncated: false,
        });
      if (!permanent) throw error;
      throw new JobError((error as Error).message, { retry: false });
    }
  };
}
