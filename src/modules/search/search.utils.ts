import {
  DEFAULT_MAX_WORDS,
  foldedPattern,
  searchWords,
} from "@softistx/mongo/search";
import type { Document, ObjectId } from "mongodb";
import {
  insightHitsStage,
  passageOf,
  textHitsStage,
} from "@/modules/files/public";

// The query pieces of a search, none of them reading a collection.

export const MAX_SNIPPET_LENGTH = 200;

// 1: the name starts with the query; 2: it holds every word; 3: a tag is
// needed; 4: a tag the AI read is needed; 5: the text of the file is needed.
export const RANK_TAG = 3;
export const RANK_AI_TAG = 4;
export const RANK_CONTENT = 5;

export interface SearchInput {
  // Already checked (`checkQuery`).
  query: string;
  families: readonly string[];
  tags: readonly string[];
  folderId: ObjectId | null;
  ownership: "MINE" | "SHARED" | null;
  modifiedFrom: Date | null;
  modifiedTo: Date | null;
  // Blob keys whose files the reader does not see.
  without?: readonly string[] | undefined;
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

// The caller's scope and the filters, one `$match` and the first stage, so
// nothing the caller cannot read is ever read back, its text included. The
// words are matched after it, by `pipelineOf`.
export function matchOf(
  input: SearchInput,
  accountId: string,
  granted: readonly ObjectId[],
): Document {
  const all: Document[] = [
    { trashedAt: null, parentId: { $ne: null } },
    readableBy(accountId, granted),
  ];
  if (input.ownership === "MINE") all.push({ ownerId: accountId });
  if (input.ownership === "SHARED") all.push({ ownerId: { $ne: accountId } });
  if (input.folderId) all.push({ ancestors: input.folderId });
  if (input.families.length > 0) all.push({ family: { $in: input.families } });
  if (input.tags.length > 0) all.push({ tags: { $all: input.tags } });
  if (input.modifiedFrom) all.push({ updatedAt: { $gte: input.modifiedFrom } });
  if (input.modifiedTo) all.push({ updatedAt: { $lt: input.modifiedTo } });
  if (input.without?.length) {
    all.push({ blobKey: { $nin: [...input.without] } });
  }
  return { $and: all };
}

const inName = (regex: RegExp): Document => ({
  $regexMatch: { input: "$name", regex },
});

const inTags = (regex: RegExp): Document => ({
  $anyElementTrue: [
    {
      $map: {
        input: { $ifNull: ["$tags", []] },
        as: "tag",
        in: { $regexMatch: { input: "$$tag", regex } },
      },
    },
  ],
});

const at = (array: unknown, index: number): Document => ({
  $arrayElemAt: [array, index],
});

// The nodes holding every word in their name, a tag, an AI tag or the text of
// their file, with their rank. The last two are looked up only when the name and the tags do not
// hold every word, and is never carried: only which words it holds.
export function wordStages(query: string): Document[] {
  const patterns = wordPatterns(query);
  const whole = foldedPattern(query);
  const starts = new RegExp(`^${whole.source}`, whole.flags);
  const textHits = { $ifNull: [{ $first: "$doc.hits" }, []] };
  const aiHits = { $ifNull: [{ $first: "$aiDoc.hits" }, []] };
  // Per word: in the name, a tag or an AI tag.
  const tagged = patterns.map((_, i) => ({
    $or: [at("$known", i), at(aiHits, i)],
  }));
  return [
    {
      $project: {
        updatedAt: 1,
        blobKey: 1,
        starts: inName(starts),
        inName: patterns.map(inName),
        known: patterns.map((regex) => ({
          $or: [inName(regex), inTags(regex)],
        })),
      },
    },
    {
      $set: {
        textKey: {
          $cond: [{ $allElementsTrue: ["$known"] }, null, "$blobKey"],
        },
      },
    },
    textHitsStage("textKey", patterns),
    insightHitsStage("textKey", patterns),
    {
      $match: {
        $expr: {
          $and: tagged.map((word, i) => ({ $or: [word, at(textHits, i)] })),
        },
      },
    },
    {
      $project: {
        updatedAt: 1,
        rank: {
          $cond: [
            "$starts",
            1,
            {
              $cond: [
                { $allElementsTrue: ["$inName"] },
                2,
                {
                  $cond: [
                    { $allElementsTrue: ["$known"] },
                    RANK_TAG,
                    {
                      $cond: [
                        { $allElementsTrue: [tagged] },
                        RANK_AI_TAG,
                        RANK_CONTENT,
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
  ];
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
    ...wordStages(query),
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

// The first typed word neither the name nor a tag holds: the one a passage of
// the text is shown around. -1 when there is none.
export function contentWordOf(
  query: string,
  name: string,
  tags: readonly string[],
): number {
  return wordPatterns(query).findIndex(
    (p) => !p.test(name) && !tags.some((tag) => p.test(tag)),
  );
}

// Where a hit matched, and what to show of it.
export function matchedAs(
  rank: number,
  query: string,
  node: { name: string; tags: readonly string[]; blobKey?: string | null },
  passages: ReadonlyMap<string, (string | null)[]>,
  insights: ReadonlyMap<string, { tags: readonly string[] }> = new Map(),
) {
  const aiTags = insights.get(node.blobKey ?? "")?.tags ?? [];
  if (rank === RANK_CONTENT) {
    const word = contentWordOf(query, node.name, [...node.tags, ...aiTags]);
    const raw = passages.get(node.blobKey ?? "")?.[word];
    return {
      matchedIn: "CONTENT" as const,
      snippet: raw ? passageOf(raw) : null,
    };
  }
  if (rank === RANK_TAG) {
    return {
      matchedIn: "TAG" as const,
      snippet: snippetOf(query, node.tags),
    };
  }
  if (rank === RANK_AI_TAG) {
    return {
      matchedIn: "AI_TAG" as const,
      snippet: snippetOf(query, aiTags),
    };
  }
  return { matchedIn: "NAME" as const, snippet: null };
}
