import { aiJobId } from "@/queues/ai";
import type { FilesMongo } from "../models";
import { type AiQueue, type AiSettings, BLOCKED_SCANS } from "../rules";
import { monthOf } from "../utils";
import { aiMonth } from "./ai.budget.service";

// The AI backfill: queues the blobs the AI had no say on, a few per run and
// never more than the month's budget has left.
export async function queueUnanalysed(
  mongo: FilesMongo,
  queue: AiQueue,
  workspaceId: string,
  options: { settings: AiSettings; batch: number; now: Date },
): Promise<number> {
  const { settings } = options;
  if (!settings.aiEnabled) return 0;
  const { files } = await aiMonth(mongo, monthOf(options.now));
  const limit = Math.min(options.batch, settings.aiMonthlyFiles - files);
  if (limit <= 0) return 0;
  const blobs = await mongo.db.blobs.findMany({
    filter: {
      aiAt: { $exists: false },
      refs: { $gt: 0 },
      scan: { $nin: BLOCKED_SCANS },
      $or: [
        { mimeType: { $in: ["image/jpeg", "image/png", "image/webp"] } },
        // A PDF only once its text was looked for.
        { mimeType: "application/pdf", textAt: { $exists: true } },
      ],
    },
    sort: { _id: 1 },
    limit,
  });
  for (const { key } of blobs) {
    const job = { workspaceId, key };
    await queue.add(job, { id: aiJobId(job) });
  }
  return blobs.length;
}
