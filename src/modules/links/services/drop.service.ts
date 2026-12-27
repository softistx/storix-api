import type { MediaBucket } from "@softistx/alxia-media";
import { toObjectId } from "@softistx/mongo";
import type { Auditor } from "@/core/audit";
import { isClientOwner } from "@/core/clients/owner";
import { membersMongo, seatOf } from "@/core/members";
import type { Notify } from "@/core/notify";
import { sniffable } from "@/core/storage";
import {
  activeWorkspaceName,
  assertWritableWorkspace,
  workspacesMongo,
} from "@/core/workspaces";
import {
  addFile,
  type ExtractionQueue,
  type FilesMongo,
  filesMongo,
  isQuotaExceeded,
  keyUnknown,
  type RenditionsQueue,
  recordFileAdd,
} from "@/modules/files/public";
import { dropClosed, dropLimit, linkNotFound } from "../links.errors";
import { type LinkDoc, linksMongo } from "../models";
import { accepts } from "../rules";
import { hashToken } from "../utils";
import {
  type HeldGrant,
  heldGrant,
  markUsed,
  type VisitDeps,
} from "./visit.service";

export interface DropDeps extends VisitDeps {
  bucket: MediaBucket | undefined;
  renditions: RenditionsQueue | undefined;
  extraction: ExtractionQueue | undefined;
  auditor: Auditor;
  notify: Notify;
}

// This grant's right to add to its drop link: the one 404 otherwise.
export async function dropGrant(
  deps: VisitDeps,
  grant: string | null,
): Promise<HeldGrant> {
  const held = await heldGrant(deps, grant);
  if (held?.link.mode !== "DROP") throw linkNotFound();
  return held;
}

// Takes the file's place under the link's caps: the check and the count are
// one write, inside the transaction that records the file, so concurrent
// uploads cannot pass a cap and a failed recording takes nothing.
async function claimDrop(
  tx: FilesMongo,
  link: LinkDoc,
  object: { size: number; mimeType: string },
): Promise<void> {
  if (!accepts(link.accept ?? [], object.mimeType, sniffable)) {
    throw dropLimit();
  }
  const within = (field: string, added: number, cap: string) => ({
    $lte: [
      { $add: [{ $ifNull: [`$received.${field}`, 0] }, added] },
      { $ifNull: [`$${cap}`, Number.MAX_SAFE_INTEGER] },
    ],
  });
  const { matchedCount } = await linksMongo(tx).db.links.raw.updateOne(
    {
      _id: toObjectId(link.id),
      mode: "DROP",
      revokedAt: null,
      $expr: {
        $and: [
          within("files", 1, "maxFiles"),
          within("bytes", object.size, "maxBytes"),
        ],
      },
    },
    {
      $inc: { "received.files": 1, "received.bytes": object.size },
      $set: { lastUsedAt: new Date() },
    },
    tx.session ? { session: tx.session } : {},
  );
  if (matchedCount === 0) throw dropLimit();
}

// Registers a file the grant uploaded into the link's folder, as its maker's,
// once. A file that is refused stays an unrecorded object, which the orphan
// sweep removes. The answer carries the name as sent: the one `KEEP_BOTH`
// picked would tell what the folder holds.
export async function addDroppedFile(
  deps: DropDeps,
  input: {
    token: string;
    grant: string | null;
    key: string;
    name: string;
  },
) {
  const held = await dropGrant(deps, input.grant);
  const { link, node, workspaceId } = held;
  if (held.record.tokenHash !== hashToken(input.token)) throw linkNotFound();
  await assertWritableWorkspace(
    workspacesMongo(deps.core as never),
    workspaceId,
  );
  if ((await deps.gate.uploader(input.key)) !== held.grantHash) {
    throw keyUnknown();
  }
  const ownerId = link.createdBy;
  if (!ownerId) throw linkNotFound();
  const core = workspacesMongo(deps.core as never);
  const members = membersMongo(deps.core as never);
  const seat = await seatOf(members, workspaceId, ownerId);
  const added = await addFile(
    filesMongo(held.database as never),
    core,
    deps.bucket,
    deps.renditions,
    deps.extraction,
    {
      workspaceId,
      accountId: seat ?? ownerId,
      key: input.key,
      name: input.name,
      parentId: node._id.toHexString(),
      onConflict: "KEEP_BOTH",
      claim: (tx, object) => claimDrop(tx, link, object),
    },
  ).catch((error: unknown) => {
    if (isQuotaExceeded(error)) throw dropClosed();
    throw error;
  });
  // Once only: a recorded blob's key is refused anyway.
  await deps.gate.forgetUpload(input.key).catch(() => {});
  await recordFileAdd(
    {
      workspaceId,
      actor: { type: "LINK", id: link.id, label: link.label ?? "link" },
      ip: null,
      auditor: deps.auditor,
    },
    added.node,
  );
  await tellOwner(deps, held, ownerId);
  await markUsed(held);
  return {
    name: input.name,
    size: added.node.size ?? 0,
    mimeType: added.node.mimeType ?? "application/octet-stream",
  };
}

// The quota's notice, and the maker's: one a visit (a grant), however many
// files. Neither fails the upload, which is recorded by now.
async function tellOwner(
  deps: DropDeps,
  held: HeldGrant,
  ownerId: string,
): Promise<void> {
  const { workspaceId, node } = held;
  const core = deps.core as never;
  try {
    const workspace = await activeWorkspaceName(core, workspaceId);
    if (workspace === null) return;
    await deps.notify.usage({
      scope: { core, tenant: { id: workspaceId, name: workspace } },
    });
    // A client app has no inbox.
    if (isClientOwner(ownerId)) return;
    const mark = `drop-notice:${held.grantHash}`;
    await deps.gate.countOnce(mark, async () => {
      await deps.notify.dropped({
        workspaceId,
        workspace,
        ownerId,
        node: { id: node._id.toHexString(), name: node.name },
      });
      return true;
    });
  } catch {
    console.error("storix-api: a drop notice was not sent");
  }
}
