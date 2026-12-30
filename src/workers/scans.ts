import type { AppRedis } from "../config/redis";
import { store } from "../config/tenancy";
import {
  filesMongo,
  type ScanWorkDeps,
  scanHandler,
} from "../modules/files/public";

// One upload at a time: the bytes are streamed to the scanner, which the
// uploads of the server share.
export const SCANS_CONCURRENCY = 1;

// Starts the antivirus rescan worker on the app's Redis, in the process of
// dist/worker.js, only with a scanner. `redis.close({ grace })` stops it after
// the running job.
export function startScansWorker(
  redis: AppRedis,
  deps: Omit<ScanWorkDeps, "mongoOf" | "renditions" | "extraction">,
  options: { concurrency?: number; log?: (message: string) => void } = {},
) {
  const log = options.log ?? ((message: string) => console.warn(message));
  const handler = scanHandler({
    ...deps,
    mongoOf: async (workspaceId) =>
      filesMongo(await store.databaseOf(workspaceId)),
    renditions: redis.queues.renditions,
    extraction: redis.queues.extraction,
  });
  const worker = redis.queues.scans.work(handler, {
    concurrency: options.concurrency ?? SCANS_CONCURRENCY,
  });
  worker.on("error", (error) => log(`scans worker: ${String(error)}`));
  worker.on("failed", ({ id, error }) =>
    log(`scan job ${id} failed: ${error.message}`),
  );
  return worker;
}
