import { sessionOf } from "@/modules/nodes/public";
import { type LinkDoc, linksCoreMongo, linksMongo } from "../models";

// Ends every link an account made, or holds the latest token of, in one
// workspace: what a member who leaves takes with them.
export async function revokeLinksOf(
  database: unknown,
  core: unknown,
  input: { workspaceId: string; accountId: string },
): Promise<void> {
  const rows = linksMongo(database).db.links;
  const theirs = await rows.findMany({
    filter: {
      revokedAt: null,
      $or: [{ createdBy: input.accountId }, { issuedBy: input.accountId }],
    },
  });
  if (theirs.length === 0) return;
  await rows.raw.updateMany(
    { _id: { $in: theirs.map((link) => link._id) } },
    { $set: { revokedAt: new Date(), updatedAt: new Date() } },
  );
  await linksCoreMongo(core).db.linkIndex.raw.deleteMany({
    workspaceId: input.workspaceId,
    linkId: { $in: theirs.map((link) => link.id) },
  });
}

// Deletes the links of nodes that are deleted for good, in the purge's
// transaction `tx`. The index is in the core database, outside that
// transaction: it goes first, so a purge that aborts leaves links that open
// nothing rather than tokens that outlive their link.
export async function dropNodeLinks(
  tx: Parameters<typeof sessionOf>[0],
  core: unknown,
  input: { workspaceId: string; nodeIds: readonly LinkDoc["nodeId"][] },
): Promise<void> {
  const session = sessionOf(tx);
  const rows = linksMongo(tx).db.links;
  const filter = { nodeId: { $in: [...input.nodeIds] } };
  const linkIds: LinkDoc["_id"][] = await rows.raw.distinct(
    "_id",
    filter,
    session,
  );
  if (linkIds.length === 0) return;
  await linksCoreMongo(core).db.linkIndex.raw.deleteMany({
    workspaceId: input.workspaceId,
    linkId: { $in: linkIds.map((id) => id.toHexString()) },
  });
  await rows.raw.deleteMany(filter, session);
}
