import { AiError, generateObject, type ModelAdapter } from "@softistx/ai-core";
import { isMediaKey, type MediaBucket } from "@softistx/alxia-media";
import { ImageError } from "@softistx/image";
import { type Handler, JobError } from "@softistx/redis";
import type { aiJob } from "@/queues/ai";
import type { FilesMongo } from "../models";
import {
  AI_MAX_TOKENS,
  AI_SYSTEM_PROMPT,
  AI_TIMEOUT_MS,
  type AiSettingsOf,
  insightSchema,
  isBlockedScan,
  isPermanentAiError,
} from "../rules";
import { monthOf, sanitisedInsight } from "../utils";
import { addTokens, aiBudget } from "./ai.budget.service";
import { type AiPictures, aiPictures } from "./ai.images.service";
import { markAnalysed, saveInsight } from "./ai.store.service";

export interface AiWorkDeps {
  bucket: MediaBucket;
  mongoOf: (workspaceId: string) => Promise<FilesMongo>;
  settingsOf: AiSettingsOf;
  model: ModelAdapter;
  now: () => Date;
}

type Images = Extract<AiPictures, { kind: "images" }>["images"];

// The one call (and at most one repair) for a blob, inside the month's budget.
// Over budget: nothing is sent and the blob stays unread for next month.
async function analyse(
  deps: AiWorkDeps,
  mongo: FilesMongo,
  job: { workspaceId: string; key: string },
  images: Images,
) {
  // Read here, right before the call: a job queued before an opt-out sends
  // nothing.
  const settings = await deps.settingsOf(job.workspaceId);
  if (!settings?.aiEnabled) return;
  const month = monthOf(deps.now());
  const budget = aiBudget(mongo, { month, cap: settings.aiMonthlyFiles });
  let reservation: Awaited<ReturnType<typeof budget.reserve>>;
  try {
    reservation = await budget.reserve(1);
  } catch (error) {
    if (error instanceof AiError && error.code === "BUDGET_EXCEEDED") return;
    throw error;
  }
  let answer: Awaited<ReturnType<typeof ask>>;
  try {
    answer = await ask(deps.model, images);
  } catch (error) {
    const spent = error instanceof AiError ? error.usage : undefined;
    await reservation.record(spent ? 1 : 0);
    if (spent) await addTokens(mongo, month, spent);
    throw error;
  }
  await addTokens(mongo, month, answer.usage);
  await saveInsight(mongo, job.key, sanitisedInsight(answer.object));
}

// Only the pictures: no file name, folder, person or id.
const ask = (model: ModelAdapter, images: Images) =>
  generateObject(
    model,
    {
      system: [{ text: AI_SYSTEM_PROMPT }],
      messages: [{ role: "user", parts: images }],
      maxTokens: AI_MAX_TOKENS,
    },
    insightSchema,
    { repair: true, signal: AbortSignal.timeout(AI_TIMEOUT_MS) },
  );

export function aiHandler(deps: AiWorkDeps): Handler<typeof aiJob> {
  return async ({ data }) => {
    const { workspaceId, key } = data;
    if (!(await deps.settingsOf(workspaceId))?.aiEnabled) return;
    const mongo = await deps.mongoOf(workspaceId);
    const blob = await mongo.db.blobs.findFirst({ key });
    if (!blob || blob.refs <= 0 || !isMediaKey(key)) return;
    if (isBlockedScan(blob.scan)) return;
    if (await mongo.db.fileInsights.findFirst({ key })) {
      await markAnalysed(mongo, key);
      return;
    }
    try {
      const pictures = await aiPictures(
        { bucket: deps.bucket, mongo },
        workspaceId,
        blob,
      );
      if (pictures.kind === "nothing") await markAnalysed(mongo, key);
      if (pictures.kind === "images") {
        await analyse(deps, mongo, data, pictures.images);
      }
    } catch (error) {
      // A damaged PDF, a refused or unusable answer: no second try. Anything
      // else is the queue's to retry.
      if (!(error instanceof ImageError) && !isPermanentAiError(error)) {
        throw error;
      }
      await saveInsight(mongo, key, null);
      throw new JobError((error as Error).message, { retry: false });
    }
  };
}
