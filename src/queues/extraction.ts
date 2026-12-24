import { type Duration, defineQueue } from "@softistx/redis";
import { z } from "zod";

// The queue of the text extraction (plan §3.10): a recorded version adds one
// job per blob whose type can be read, the worker (`src/worker.ts`) stores the
// text the search matches. A failed run is retried with a growing backoff; the
// handler writes the `failed` row when the last attempt is spent
// (src/modules/files/services/extraction.service.ts).

export const EXTRACTION_QUEUE = "extraction";

// Which blob of which workspace to read. Blobs are immutable, so is their text.
export const extractionJob = z.object({
  workspaceId: z.string().min(1),
  key: z.string().min(1),
});
export type ExtractionJob = z.output<typeof extractionJob>;

// One job per blob, however often it is added: `<workspaceId>:<key>`.
export const extractionJobId = ({ workspaceId, key }: ExtractionJob) =>
  `${workspaceId}:${key}`;

export const parseExtractionJobId = (id: string): ExtractionJob | null => {
  const [workspaceId, key] = id.split(":");
  return workspaceId && key ? { workspaceId, key } : null;
};

/** What a spec changes to wait milliseconds, not seconds. */
export type ExtractionQueueOptions = {
  attempts?: number;
  backoff?: { base: Duration; max: Duration };
};

export function defineExtractionQueue(options: ExtractionQueueOptions = {}) {
  return defineQueue({
    name: EXTRACTION_QUEUE,
    schema: extractionJob,
    attempts: options.attempts ?? 4,
    backoff: options.backoff ?? { base: "10s", max: "10m" },
    timeout: "2m",
    lease: "3m",
    keepCompleted: { age: "1h", count: 1_000 },
    keepFailed: "7d",
  });
}

export const extraction = defineExtractionQueue();
