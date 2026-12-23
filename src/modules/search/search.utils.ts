import {
  DEFAULT_MAX_WORDS,
  foldedPattern,
  searchFilter,
  searchWords,
} from "@softistx/mongo/search";
import type { Document, ObjectId } from "mongodb";

// The query pieces of a search, none of them reading a collection.

export const MAX_SNIPPET_LENGTH = 200;

// 1: the name starts with the query; 2: it holds every word; 3: a tag is needed.
export const RANK_TAG = 3;

export interface SearchInput {
  // Already checked (`checkQuery`).
  query: string;
  families: readonly string[];
  tags: readonly string[];
  folderId: ObjectId | null;
  ownership: "MINE" | "SHARED" | null;
  modifiedFrom: Date | null;
  modifiedTo: Date | null;
}

// Where a page ends, and where the next one starts after.
export interface SearchPosition {
  rank: number;
  updatedAt: Date;
  _id: ObjectId;
}

// One pattern per typed word that counts, as `searchFilter` keeps them.
export const wordPatterns = (query: string): RegExp[] =>
  searchWords(query).slice(0, DEFAULT_MAX_WORDS).map(foldedPattern);

// What the caller may read: what they own, what they hold a grant on and what
// sits under it.
export const readableBy = (
  accountId: string,
  granted: readonly ObjectId[],
): Document => ({
  $or: [
    { ownerId: accountId },
    ...(granted.length > 0
      ? [{ _id: { $in: granted } }, { ancestors: { $in: granted } }]
      : []),
  ],
});

// Every condition of a search, the caller's scope first: one `$match`, so
// nothing the caller cannot read is ever read back.
export function matchOf(
  input: SearchInput,
  accountId: string,
  granted: readonly ObjectId[],
): Document {
  const all: Document[] = [
    { trashedAt: null, parentId: { $ne: null } },
    readableBy(accountId, granted),
    searchFilter(input.query, { field: ["name", "tags"], mode: "raw" }),
  ];
  if (input.ownership === "MINE") all.push({ ownerId: accountId });
  if (input.ownership === "SHARED") all.push({ ownerId: { $ne: accountId } });
  if (input.folderId) all.push({ ancestors: input.folderId });
  if (input.families.length > 0) all.push({ family: { $in: input.families } });
  if (input.tags.length > 0) all.push({ tags: { $all: input.tags } });
  if (input.modifiedFrom) all.push({ updatedAt: { $gte: input.modifiedFrom } });
  if (input.modifiedTo) all.push({ updatedAt: { $lt: input.modifiedTo } });
  return { $and: all };
}

// The rank of a node the query already matched.
export function rankOf(query: string): Document {
  const whole = foldedPattern(query);
  const starts = new RegExp(`^${whole.source}`, whole.flags);
  const inName = (regex: RegExp) => ({
    $regexMatch: { input: "$name", regex },
  });
  const inEveryWord = { $and: wordPatterns(query).map(inName) };
  return {
    $cond: [inName(starts), 1, { $cond: [inEveryWord, 2, RANK_TAG] }],
  };
}

const afterPosition = ({ rank, updatedAt, _id }: SearchPosition): Document => ({
  $or: [
    { rank: { $gt: rank } },
    { rank, updatedAt: { $lt: updatedAt } },
    { rank, updatedAt, _id: { $lt: _id } },
  ],
});

// One page of positions, and one more to know whether another page follows.
export function pipelineOf(
  match: Document,
  query: string,
  first: number,
  after: SearchPosition | null,
): Document[] {
  return [
    { $match: match },
    { $project: { updatedAt: 1, rank: rankOf(query) } },
    ...(after ? [{ $match: afterPosition(after) }] : []),
    { $sort: { rank: 1, updatedAt: -1, _id: -1 } },
    { $limit: first + 1 },
  ];
}

// The tags holding a typed word, joined and cut; a name match shows none.
export function snippetOf(
  query: string,
  tags: readonly string[],
): string | null {
  const patterns = wordPatterns(query);
  const matching = tags.filter((tag) => patterns.some((p) => p.test(tag)));
  return matching.join(", ").slice(0, MAX_SNIPPET_LENGTH) || null;
}
