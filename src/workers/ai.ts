import type { ModelAdapter } from "@softistx/ai-core";
import type { MediaBucket } from "@softistx/alxia-media";
import type { AppRedis } from "../config/redis";
import { store } from "../config/tenancy";
import {
  type AiSettingsOf,
  aiHandler,
  filesMongo,
} from "../modules/files/public";

// Starts the AI worker on the app's Redis, in the process of dist/worker.js: one
// blob at a time. Only with a provider configured (src/worker.ts).
export function startAiWorker(
  redis: AppRedis,
  bucket: MediaBucket,
  model: ModelAdapter,
  settingsOf: AiSettingsOf,
  options: { log?: (message: string) => void } = {},
) {
  const log = options.log ?? ((message: string) => console.warn(message));
  const worker = redis.queues.ai.work(
    aiHandler({
      bucket,
      mongoOf: async (workspaceId: string) =>
        filesMongo(await store.databaseOf(workspaceId)),
      settingsOf,
      model,
      now: () => new Date(),
    }),
    { concurrency: 1 },
  );
  worker.on("error", (error) => log(`ai worker: ${String(error)}`));
  worker.on("failed", ({ id, error }) =>
    log(`ai job ${id} failed: ${error.message}`),
  );
  return worker;
}
