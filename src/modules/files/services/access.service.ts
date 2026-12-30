import { clientOwner } from "@/core/clients/owner";
import { membersMongo, type Seat, seatOf } from "@/core/members";
import { grantedNodeIds } from "@/modules/shares/public";
import type { FilesMongo } from "../models";
import { mayOpenBlob } from "./scan.service";

// The live nodes that hold a `files` key: in their content, in a kept version or
// as the crops of either. A reader narrows it to what they may see.
export async function heldByKey(mongo: FilesMongo, key: string) {
  // A crops key (a focal point's crops) reads as the blob it belongs to.
  const cropsOf = await mongo.db.blobs.raw.findOne(
    { $or: [{ key }, { crops: key }] },
    { projection: { key: 1 } },
  );
  const blobKey = cropsOf?.key ?? key;
  const fileIds = await mongo.db.versions.raw.distinct("fileId", { blobKey });
  return {
    trashedAt: null,
    $or: [{ blobKey }, { _id: { $in: fileIds } }],
  };
}

// Whether the account may read a `files` object: a live node holds the key, as
// its blob or as one of its versions', and the caller reaches it as a viewer at
// least (their own tree, a share on it or a folder above it, or a client app's
// tree for an admin). A revoked
// grant ends the access on the next read.
export async function mayRead(
  mongo: FilesMongo,
  read: { key: string; accountId: string; workspaceId: string; core: unknown },
): Promise<boolean> {
  // An infected file opens to nobody, a pending one to its uploader alone,
  // whatever else they may reach.
  if (!(await mayOpenBlob(mongo, read.key, read.accountId))) return false;
  const seat: Seat | null = await seatOf(
    membersMongo(read.core),
    read.workspaceId,
    read.accountId,
  );
  const who = seat ?? read.accountId;
  const held = await heldByKey(mongo, read.key);
  if (await mongo.db.nodes.findFirst({ ...held, ownerId: read.accountId })) {
    return true;
  }
  // An admin of the workspace also views what a client app owns.
  if (seat?.admin === true) {
    const ofClient = await mongo.db.nodes.findFirst({
      $and: [held, { ownerId: { $regex: `^${clientOwner("")}` } }],
    });
    if (ofClient) return true;
  }
  const granted = await grantedNodeIds(mongo, who);
  if (granted.length === 0) return false;
  const reached = await mongo.db.nodes.findFirst({
    $and: [
      held,
      { $or: [{ _id: { $in: granted } }, { ancestors: { $in: granted } }] },
    ],
  });
  return reached !== null;
}
