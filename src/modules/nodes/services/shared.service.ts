import { accountOf, type Who } from "@/core/members";
import { grantedBy, grantedNodeIds } from "@/modules/shares/public";
import { nodesMongo } from "../models";
import { type NodeFilter, narrowingOf, orderOf, pageNodes } from "../utils";

export interface SharedInput {
  who: Who;
  filter?: NodeFilter | null | undefined;
  first: number;
  after?: string | null | undefined;
}

// One page of a shared list, narrowed by the filter. An empty id set still goes
// through the paging, so a cursor of another listing is refused whatever the
// caller holds. The filter enters the scope only when it narrows.
function sharedPage(
  database: unknown,
  base: Record<string, unknown>,
  list: "with-me" | "by-me",
  input: SharedInput,
) {
  const { clauses, scope } = narrowingOf(input.filter);
  return pageNodes((q) => nodesMongo(database).db.nodes.findMany(q), {
    base: [base, ...clauses],
    order: orderOf("NAME", 1),
    scope: JSON.stringify([
      "shared",
      list,
      ...(clauses.length > 0 ? scope : []),
    ]),
    first: input.first,
    after: input.after,
  });
}

// What is shared with the caller, by their member or one of their teams: the
// topmost shared node only, never a node under another one that is shared
// with them too. The caller's own nodes and trashed ones are left out.
async function withMe(database: unknown, who: Who) {
  const ids = await grantedNodeIds(database, who);
  return {
    _id: { $in: ids },
    trashedAt: null,
    ownerId: { $ne: accountOf(who) },
    ancestors: { $nin: ids },
  };
}

// What the caller shares: the live nodes whose grants they made and that they
// can still read (their own, or under a grant they hold), the topmost only. A
// node under another readable shared one is left to it; one under a shared
// node the caller can no longer read is their topmost readable node. A revoked
// editor, or a node moved out of their reach, drops out of the list.
async function byMe(database: unknown, who: Who) {
  const made = await grantedBy(database, accountOf(who));
  const held = await grantedNodeIds(database, who);
  const readable = (
    await nodesMongo(database).db.nodes.findMany({
      filter: {
        _id: { $in: made },
        $or: [
          { ownerId: accountOf(who) },
          { _id: { $in: held } },
          { ancestors: { $in: held } },
        ],
      },
    })
  ).map((node) => node._id);
  return {
    _id: { $in: readable },
    trashedAt: null,
    ancestors: { $nin: readable },
  };
}

export async function sharedWithMe(database: unknown, input: SharedInput) {
  const base = await withMe(database, input.who);
  return sharedPage(database, base, "with-me", input);
}

export async function sharedByMe(database: unknown, input: SharedInput) {
  const base = await byMe(database, input.who);
  return sharedPage(database, base, "by-me", input);
}

// How many nodes each list holds under one filter.
export async function sharedCounts(
  database: unknown,
  input: Pick<SharedInput, "who" | "filter">,
) {
  const { clauses } = narrowingOf(input.filter);
  const { nodes } = nodesMongo(database).db;
  const count = async (base: Promise<Record<string, unknown>>) =>
    nodes.count({ $and: [await base, ...clauses] } as never);
  const [received, given] = await Promise.all([
    count(withMe(database, input.who)),
    count(byMe(database, input.who)),
  ]);
  return { withMe: received, byMe: given };
}
