import type { ObjectId } from "mongodb";
import { accountOf, type Who } from "@/core/members";
import { fail } from "@/i18n/fail";
import {
  decodeCursor,
  encodeCursor,
  folderFor,
  type NodeDoc,
  type NodesMongo,
  nodeView,
} from "@/modules/nodes/public";
import { grantedNodeIds } from "@/modules/shares/public";
import { checkQuery } from "./search.rules";
import {
  matchOf,
  pipelineOf,
  RANK_TAG,
  readableBy,
  type SearchInput,
  type SearchPosition,
  snippetOf,
} from "./search.utils";

export interface SearchRequest
  extends Omit<SearchInput, "folderId" | "families" | "tags"> {
  families: readonly string[] | null | undefined;
  tags: readonly string[] | null | undefined;
  folderId: string | null | undefined;
  first: number;
  after: string | null | undefined;
  who: Who;
}

// What the search of a request is, the caller aside: what its cursor is bound
// to, and what its query is built from.
async function inputOf(
  mongo: NodesMongo,
  request: SearchRequest,
): Promise<SearchInput> {
  const query = checkQuery(request.query);
  if (query === null) {
    throw fail("search.errors.query-too-short", {
      status: 400,
      field: "query",
    });
  }
  const folder = request.folderId
    ? await folderFor(mongo, request.folderId, request.who, "VIEWER")
    : null;
  const tags = (request.tags ?? []).map((tag) => tag.trim().toLowerCase());
  return {
    query,
    families: [...new Set(request.families ?? [])].toSorted(),
    tags: [...new Set(tags.filter(Boolean))].toSorted(),
    folderId: folder?._id ?? null,
    ownership: request.ownership,
    modifiedFrom: request.modifiedFrom,
    modifiedTo: request.modifiedTo,
  };
}

const positionOf = (scope: string, cursor: string): SearchPosition => {
  const [rank, updatedAt, _id] = decodeCursor(scope, cursor, 3);
  return { rank, updatedAt, _id } as SearchPosition;
};

// The nodes of these ids the filter keeps, by id.
async function byId(
  mongo: NodesMongo,
  ids: readonly ObjectId[],
  filter: Record<string, unknown>,
): Promise<Map<string, NodeDoc>> {
  if (ids.length === 0) return new Map();
  const nodes = await mongo.db.nodes.findMany({
    filter: { $and: [{ _id: { $in: ids } }, filter] },
  });
  return new Map(nodes.map((node) => [node.id, node]));
}

// The folders the page's nodes sit in, those the caller can read, in one read.
const parentsOf = (
  mongo: NodesMongo,
  nodes: readonly NodeDoc[],
  accountId: string,
  granted: readonly ObjectId[],
) =>
  byId(
    mongo,
    nodes.flatMap((node) => node.parentId ?? []),
    { $and: [{ trashedAt: null }, readableBy(accountId, granted)] },
  );

export async function searchNodes(mongo: NodesMongo, request: SearchRequest) {
  const input = await inputOf(mongo, request);
  const scope = JSON.stringify(["search", input]);
  const after = request.after ? positionOf(scope, request.after) : null;
  const accountId = accountOf(request.who);
  const granted = await grantedNodeIds(mongo, request.who);
  const match = matchOf(input, accountId, granted);
  const rows = await mongo.db.nodes.aggregateRead<SearchPosition>(
    pipelineOf(match, input.query, request.first, after),
  );
  const page = rows.slice(0, request.first);
  const last = rows.length > request.first ? page.at(-1) : undefined;
  const found = await byId(
    mongo,
    page.map((row) => row._id),
    {},
  );
  const nodes = [...found.values()];
  const parents = await parentsOf(mongo, nodes, accountId, granted);
  return {
    hits: page.flatMap((row) => {
      const node = found.get(row._id.toHexString());
      if (!node) return [];
      const parent = parents.get(node.parentId?.toHexString() ?? "");
      const byTag = row.rank === RANK_TAG;
      return {
        node: nodeView(node),
        matchedIn: byTag ? ("TAG" as const) : ("NAME" as const),
        snippet: byTag ? snippetOf(input.query, node.tags) : null,
        parent: parent ? nodeView(parent) : null,
      };
    }),
    pageInfo: {
      startCursor: null,
      endCursor: last
        ? encodeCursor(scope, [last.rank, last.updatedAt, last._id])
        : null,
      hasNextPage: last !== undefined,
      hasPreviousPage: after !== null,
    },
  };
}
