import { toObjectId } from "@softistx/mongo";
import { nodesMongo } from "@/modules/nodes/public";
import { type LinkDoc, linksMongo } from "../models";
import { type LinkStatus, statusClause } from "../rules";

// The live and expired links of nodes, newest first, one list per id.
export async function linksOnNodes(
  database: unknown,
  nodeIds: readonly string[],
): Promise<LinkDoc[][]> {
  const found = await linksMongo(database).db.links.findMany({
    filter: {
      nodeId: { $in: nodeIds.map((id) => toObjectId(id)) },
      revokedAt: null,
    },
    sort: { _id: -1 },
  });
  return nodeIds.map((id) =>
    found.filter((link) => link.nodeId.toHexString() === id),
  );
}

// What an account that is no administrator lists: the links it made or
// reissued, and the links on the nodes of its own tree.
async function filterOf(database: unknown, accountId: string) {
  const linked = await linksMongo(database).db.links.raw.distinct("nodeId");
  const mine = await nodesMongo(database).db.nodes.raw.distinct("_id", {
    _id: { $in: linked },
    ownerId: accountId,
  });
  return {
    $or: [
      { createdBy: accountId },
      { issuedBy: accountId },
      { nodeId: { $in: mine } },
    ],
  };
}

// One page of the links the caller manages, newest first: every link of the
// workspace for an administrator. Revoked ones are kept in the list, unless a
// status leaves them out.
export async function listLinks(
  database: unknown,
  input: {
    accountId: string;
    admin: boolean;
    status?: LinkStatus | null | undefined;
    first: number;
    before: string | null;
  },
): Promise<{ links: LinkDoc[]; more: boolean }> {
  const scoped = input.admin ? {} : await filterOf(database, input.accountId);
  const found = await linksMongo(database).db.links.findMany({
    filter: {
      ...scoped,
      ...(input.status && statusClause(input.status, new Date())),
      ...(input.before && { _id: { $lt: toObjectId(input.before) } }),
    },
    sort: { _id: -1 },
    limit: input.first + 1,
  });
  return {
    links: found.slice(0, input.first),
    more: found.length > input.first,
  };
}
