import type { MediaBucket } from "@softistx/alxia-media";
import type { AppRedis } from "../config/redis";
import { store } from "../config/tenancy";
import {
  type AiAnnounce,
  extractionHandler,
  filesMongo,
  markExtractionFailed,
  type PdfText,
} from "../modules/files/public";

// One file at a time: reading a PDF's text holds the whole object in memory, and
// the renditions run in the same process.
export const EXTRACTION_CONCURRENCY = 1;

// Starts the text extraction worker on the app's Redis, in the process of
// dist/worker.js. `redis.close({ grace })` stops it after the running job.
export function startExtractionWorker(
  redis: AppRedis,
  bucket: MediaBucket,
  pdfText: PdfText,
  options: {
    announce?: AiAnnounce;
    concurrency?: number;
    log?: (message: string) => void;
  } = {},
) {
  const log = options.log ?? ((message: string) => console.warn(message));
  const deps = {
    bucket,
    ...(options.announce && { announce: options.announce }),
    mongoOf: async (workspaceId: string) =>
      filesMongo(await store.databaseOf(workspaceId)),
    pdfText,
  };
  const worker = redis.queues.extraction.work(extractionHandler(deps), {
    concurrency: options.concurrency ?? EXTRACTION_CONCURRENCY,
  });
  worker.on("error", (error) => log(`extraction worker: ${String(error)}`));
  worker.on("failed", ({ id, error }) => {
    log(`extraction job ${id} failed: ${error.message}`);
    // The handler records the failure itself; this covers a run that never got to.
    markExtractionFailed(deps, id).catch((cause) =>
      log(
        `extraction job ${id}: could not record the failure: ${String(cause)}`,
      ),
    );
  });
  return worker;
}
