import { type Duration, defineQueue } from "@softistx/redis";
import { z } from "zod";

// The queue of the rescan: a blob recorded while the scanner could not answer
// is `PENDING` and adds one job, the worker (`src/worker.ts`) streams the
// object to the scanner until it gives a verdict
// (src/modules/files/services/scan.worker.service.ts). No verdict is a failed
// run, retried with a growing backoff, and never a clean file.

export const SCANS_QUEUE = "scans";

// Which blob of which workspace to scan.
export const scanJob = z.object({
  workspaceId: z.string().min(1),
  key: z.string().min(1),
});
export type ScanJob = z.output<typeof scanJob>;

// One job per blob: `<workspaceId>:<key>`.
export const scanJobId = ({ workspaceId, key }: ScanJob) =>
  `${workspaceId}:${key}`;

/** What a spec changes to wait milliseconds, not seconds. */
export type ScansQueueOptions = {
  attempts?: number;
  backoff?: { base: Duration; max: Duration };
};

export function defineScansQueue(options: ScansQueueOptions = {}) {
  return defineQueue({
    name: SCANS_QUEUE,
    schema: scanJob,
    attempts: options.attempts ?? 8,
    backoff: options.backoff ?? { base: "30s", max: "30m" },
    // A scan of the largest file takes up to 120 s.
    timeout: "5m",
    lease: "6m",
    // The id is free again soon after the job ends, so that the sweep's
    // requeue of a file still `PENDING` is not taken for the old job.
    keepCompleted: false,
    keepFailed: "5m",
  });
}

export const scans = defineScansQueue();
