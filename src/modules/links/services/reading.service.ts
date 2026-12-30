import { toObjectId } from "@softistx/mongo";
import { filesMongo, mayOpenBlob } from "@/modules/files/public";
import { nodesMongo } from "@/modules/nodes/public";
import { linksMongo } from "../models";
import { exhausted } from "../rules";
import { hashToken } from "../utils";
import {
  type HeldGrant,
  heldGrant,
  markUsed,
  type VisitDeps,
} from "./visit.service";

export interface GrantedRead {
  grant: string | null;
  key: string;
  // A rendition is asked (`/<size>`), or only the headers.
  sized: boolean;
  head: boolean;
}

// One more download, unless the cap is reached: the check and the count are
// one write, so concurrent downloads cannot pass it.
async function countDownload(held: HeldGrant): Promise<boolean> {
  const { modifiedCount } = await linksMongo(
    held.database,
  ).db.links.raw.updateOne(
    {
      _id: toObjectId(held.link.id),
      $or: [
        { maxDownloads: null },
        { $expr: { $lt: ["$downloads", "$maxDownloads"] } },
      ],
    },
    { $inc: { downloads: 1 }, $set: { lastUsedAt: new Date() } },
  );
  return modifiedCount === 1;
}

// Whether a grant reads this object: a live file of
// the linked subtree holds the key. One download is the first time a grant
// takes a file's original bytes; its later ranges and repeats, its renditions
// and `HEAD` count nothing. Once the cap is reached, only the files this grant
// has already counted are read.
export async function mayReadByGrant(
  deps: VisitDeps,
  read: GrantedRead,
): Promise<boolean> {
  const held = await heldGrant(deps, read.grant);
  // A drop link reads nothing.
  if (!held || held.link.mode === "DROP") return false;
  const root = held.link.nodeId;
  const file = await nodesMongo(held.database).db.nodes.findFirst({
    type: "FILE",
    trashedAt: null,
    $and: [
      { $or: [{ _id: root }, { ancestors: root }] },
      { $or: [{ blobKey: read.key }, { cropsKey: read.key }] },
    ],
  });
  if (!file) return false;
  // A visitor reads neither a pending nor an infected file, nor its sizes.
  const files = filesMongo(held.database);
  if (!(await mayOpenBlob(files, file.blobKey as string, null))) return false;
  // The crops' own object is only ever a source of sizes.
  if (!read.sized && file.blobKey !== read.key) return false;
  const mark = hashToken(`${held.grantHash}:${file.blobKey}`);
  if (exhausted(held.link) && !(await deps.gate.counted(mark))) return false;
  if (!read.sized && !read.head) {
    const allowed = await deps.gate.countOnce(mark, () => countDownload(held));
    if (!allowed) return false;
  }
  await markUsed(held);
  return true;
}
