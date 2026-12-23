import { clientOwner } from "@/core/clients/owner";
import { membersMongo, type Seat, seatOf } from "@/core/members";
import { grantedNodeIds } from "@/modules/shares/public";
import type { FilesMongo } from "../models";

// Whether the account may read a `files` object: a live node holds the key, as
// its blob or as one of its versions', and the caller reaches it as a viewer at
// least (their own tree, a share on it or a folder above it, or a client app's
// tree for an admin). A revoked
// grant ends the access on the next read.
export async function mayRead(
  mongo: FilesMongo,
  read: { key: string; accountId: string; workspaceId: string; core: unknown },
): Promise<boolean> {
  const seat: Seat | null = await seatOf(
    membersMongo(read.core),
    read.workspaceId,
    read.accountId,
  );
  const who = seat ?? read.accountId;
  // A crops key (a focal point's crops) reads as the blob it belongs to.
  const cropsOf = await mongo.db.blobs.raw.findOne(
    { $or: [{ key: read.key }, { crops: read.key }] },
    { projection: { key: 1 } },
  );
  const key = cropsOf?.key ?? read.key;
  const fileIds = await mongo.db.versions.raw.distinct("fileId", {
    blobKey: key,
  });
  const held = {
    trashedAt: null,
    $or: [{ blobKey: key }, { _id: { $in: fileIds } }],
  };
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
