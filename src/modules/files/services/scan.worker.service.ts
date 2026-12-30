import { type MediaBucket, mediaPlace } from "@softistx/alxia-media";
import { type Handler, JobError } from "@softistx/redis";
import type { Scanner, Verdict } from "@softistx/scan";
import type { Auditor } from "@/core/audit";
import { isClientOwner } from "@/core/clients/owner";
import type { Notify } from "@/core/notify";
import { extractionJobId } from "@/queues/extraction";
import { renditionJobId } from "@/queues/renditions";
import type { scanJob } from "@/queues/scan";
import type { FilesMongo } from "../models";
import {
  type ExtractionQueue,
  type FileScan,
  type RenditionsQueue,
  textKindOf,
} from "../rules";

export interface ScanWorkDeps {
  scanner: Scanner;
  bucket: MediaBucket;
  mongoOf: (workspaceId: string) => Promise<FilesMongo>;
  // The workspace's name, for the notice.
  workspaceName: (workspaceId: string) => Promise<string | null>;
  auditor: Auditor;
  notify: Pick<Notify, "infected">;
  renditions: RenditionsQueue;
  extraction: ExtractionQueue;
}

export const SCAN_JOB_TIMEOUT_MS = 120_000;

const storedAs: Record<Verdict["status"], FileScan> = {
  clean: "CLEAN",
  infected: "INFECTED",
  unscannable: "UNSCANNABLE",
};

// Rescans one blob recorded `PENDING`. No answer of the scanner fails the job,
// which is retried: nothing is ever marked clean for want of a verdict. The
// verdict is written only over `PENDING`, so a repeated job does nothing and
// the audit entry and the notices are made once.
export function scanHandler(deps: ScanWorkDeps): Handler<typeof scanJob> {
  return async ({ data, signal }) => {
    const { workspaceId, key } = data;
    const mongo = await deps.mongoOf(workspaceId);
    const blob = await mongo.db.blobs.findFirst({ key });
    if (blob?.scan !== "PENDING") return;
    const place = mediaPlace("files", `workspaces/${workspaceId}`);
    const opened = await deps.bucket.open({ key: place(key) });
    if (!opened)
      throw new JobError(`the original of ${key} is gone`, { retry: false });
    const verdict = await deps.scanner.scan(opened.stream, {
      signal,
      timeoutMs: SCAN_JOB_TIMEOUT_MS,
    });
    const written = await mongo.db.blobs.raw.updateOne(
      { key, scan: "PENDING" },
      { $set: { scan: storedAs[verdict.status] } },
    );
    if (written.modifiedCount === 0) return;
    if (verdict.status === "infected")
      await reportInfected(deps, mongo, workspaceId, blob, verdict.signature);
    else await release(deps, mongo, workspaceId, blob);
  };
}

interface Scanned {
  key: string;
  size: number;
  mimeType: string;
  uploadedBy?: string | null | undefined;
}

// Never the bytes again: the previews still being made are given up, the
// event is written once, and each owner of a file holding the blob is told.
async function reportInfected(
  deps: ScanWorkDeps,
  mongo: FilesMongo,
  workspaceId: string,
  blob: Scanned,
  signature: string,
): Promise<void> {
  const { key } = blob;
  console.warn(
    `storix-api: a stored file of workspace ${workspaceId} is infected (${signature})`,
  );
  for (const field of ["status", "cropsStatus"] as const)
    await mongo.db.nodes.raw.updateMany(
      { blobKey: key, [field]: "PROCESSING" },
      { $set: { [field]: "FAILED" } },
    );
  const fileIds = await mongo.db.versions.raw.distinct("fileId", {
    blobKey: key,
  });
  const nodes = await mongo.db.nodes.raw
    .find(
      { $or: [{ blobKey: key }, { _id: { $in: fileIds } }] },
      { projection: { name: 1, ownerId: 1 }, sort: { _id: 1 } },
    )
    .toArray();
  const [first] = nodes;
  if (!first) return;
  await deps.auditor.record({
    workspaceId,
    actor: { type: "SYSTEM", id: "antivirus", label: null },
    action: "file.infected",
    target: { type: "NODE", id: String(first._id), name: first.name },
    meta: { signature, contentType: blob.mimeType, size: blob.size },
  });
  const told = new Map<string, { id: string; name: string }>();
  for (const node of nodes) {
    const ownerId = node.ownerId ?? blob.uploadedBy;
    // A client app has no inbox.
    if (!ownerId || isClientOwner(ownerId) || told.has(ownerId)) continue;
    told.set(ownerId, { id: String(node._id), name: node.name });
  }
  const workspace = (await deps.workspaceName(workspaceId)) ?? "";
  for (const [ownerId, node] of told)
    await deps.notify.infected({ workspaceId, workspace, ownerId, node });
}

// The blob may be read: what waited for the verdict is queued. A queue that
// refuses is left to the sweep's requeue and backfill, which no longer skip it.
async function release(
  deps: ScanWorkDeps,
  mongo: FilesMongo,
  workspaceId: string,
  blob: Scanned,
): Promise<void> {
  const { key } = blob;
  const nodes = await mongo.db.nodes.raw
    .find(
      {
        blobKey: key,
        $or: [{ status: "PROCESSING" }, { cropsStatus: "PROCESSING" }],
      },
      { projection: { status: 1, cropsStatus: 1, focalPoint: 1 } },
    )
    .toArray();
  try {
    for (const node of nodes) {
      const job = { workspaceId, key, focalPoint: node.focalPoint ?? null };
      const crops = node.status !== "PROCESSING";
      // Two nodes at one focal point share the job's id, and so the job.
      await deps.renditions.add(
        { ...job, ...(crops && { crops: true }) },
        { id: renditionJobId(job, crops ? "scanned-crops" : "scanned") },
      );
    }
    if (textKindOf(blob.mimeType)) {
      const job = { workspaceId, key };
      await deps.extraction.add(job, {
        id: `${extractionJobId(job)}:scanned`,
      });
    }
  } catch (error) {
    console.error(
      `storix-api: could not queue what waited for the scan of ${key} in workspace ${workspaceId}: ${error instanceof Error ? error.message : error}`,
    );
  }
}
