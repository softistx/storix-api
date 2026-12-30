import { toObjectId } from "@softistx/mongo";
import { filesMongo, heldByKey, mayOpenBlob } from "@/modules/files/public";
import type { Grant } from "./grant.service";

// Whether a token may read a `files` key: a live node of the app's space, inside
// the token's folder, holds it.
export async function reads(grant: Grant, key: string): Promise<boolean> {
  const mongo = filesMongo(grant.database as never);
  // A token is no account: nothing pending or infected.
  if (!(await mayOpenBlob(mongo, key, null))) return false;
  const folder = toObjectId(grant.folderId);
  const found = await mongo.db.nodes.findFirst({
    $and: [
      await heldByKey(mongo, key),
      { spaceId: grant.bindingId },
      { $or: [{ _id: folder }, { ancestors: folder }] },
    ],
  });
  return Boolean(found);
}
