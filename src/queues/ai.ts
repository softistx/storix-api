import { type Duration, defineQueue } from "@softistx/redis";
import { z } from "zod";

export const AI_QUEUE = "ai";

// One job per blob: the AI tags and the OCR text of a picture or a scanned PDF.
export const aiJob = z.object({
  workspaceId: z.string().min(1),
  key: z.string().min(1),
});

export const aiJobId = (job: z.infer<typeof aiJob>) =>
  `${job.workspaceId}:${job.key}`;

/** What a spec changes to wait milliseconds, not seconds. */
export type AiQueueOptions = {
  attempts?: number;
  backoff?: { base: Duration; max: Duration };
};

export function defineAiQueue(options: AiQueueOptions = {}) {
  return defineQueue({
    name: AI_QUEUE,
    schema: aiJob,
    attempts: options.attempts ?? 4,
    backoff: options.backoff ?? { base: "10s", max: "10m" },
    timeout: "3m",
    lease: "4m",
    keepCompleted: { age: "1h", count: 1_000 },
    keepFailed: "7d",
  });
}

export const ai = defineAiQueue();
