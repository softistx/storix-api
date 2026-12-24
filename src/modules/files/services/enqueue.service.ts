import type { NodeDoc } from "@/modules/nodes/public";
import { aiJobId } from "@/queues/ai";
import { extractionJobId } from "@/queues/extraction";
import { type RenditionJob, renditionJobId } from "@/queues/renditions";
import type { FilesMongo } from "../models";
import {
  type ExtractionQueue,
  type RenditionsQueue,
  textKindOf,
} from "../rules";
import type { AiQueue, AiSettingsOf } from "../rules/ai.rules";

// Adds the node's `renditions` job (`redo` names a repeat of the same blob's
// job, see `renditionJobId`). When Redis refuses it, the previews are given
// up: the node is `FAILED` (logged), never left `PROCESSING` for ever (a
// crops job gives up the `cropsStatus` alone).
export async function enqueue(
  mongo: FilesMongo,
  queue: RenditionsQueue,
  job: RenditionJob,
  node: NodeDoc,
  redo?: string,
): Promise<NodeDoc> {
  try {
    await queue.add(job, { id: renditionJobId(job, redo) });
    return node;
  } catch (error) {
    console.error(
      `storix-api: could not queue the renditions of ${job.key} in workspace ${job.workspaceId}: ${error instanceof Error ? error.message : error}`,
    );
    // The file is recorded either way: a second failure is logged, not thrown.
    const field = job.crops ? "cropsStatus" : "status";
    await mongo.db.nodes
      .updateMany(
        { blobKey: job.key, [field]: "PROCESSING" },
        { [field]: "FAILED" },
        { audit: false },
      )
      .catch((cause) =>
        console.error(`storix-api: could not mark ${job.key} FAILED: ${cause}`),
      );
    return job.crops
      ? { ...node, cropsStatus: "FAILED" }
      : { ...node, status: "FAILED" };
  }
}

// Adds the blob's `extraction` job, when its type can be read. A refusal is
// logged and nothing else: the file, its status and its previews do not depend
// on its text, and the sweep's backfill queues it again.
export async function enqueueExtraction(
  queue: ExtractionQueue | undefined,
  workspaceId: string,
  key: string,
  mimeType: string,
): Promise<void> {
  if (!queue || !textKindOf(mimeType)) return;
  const job = { workspaceId, key };
  try {
    await queue.add(job, { id: extractionJobId(job) });
  } catch (error) {
    console.error(
      `storix-api: could not queue the text of ${key} in workspace ${workspaceId}: ${error instanceof Error ? error.message : error}`,
    );
  }
}

// Adds the blob's `ai` job when the workspace opted in. A refusal is logged and
// nothing else: the sweep's backfill queues it again.
export async function enqueueAi(
  queue: AiQueue,
  settingsOf: AiSettingsOf,
  workspaceId: string,
  key: string,
): Promise<void> {
  try {
    if (!(await settingsOf(workspaceId))?.aiEnabled) return;
    const job = { workspaceId, key };
    await queue.add(job, { id: aiJobId(job) });
  } catch (error) {
    console.error(
      `storix-api: could not queue the AI reading of ${key} in workspace ${workspaceId}: ${error instanceof Error ? error.message : error}`,
    );
  }
}
