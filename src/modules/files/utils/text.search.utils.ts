import type { Document } from "mongodb";

// How a search reads the extracted texts, without ever bringing one back whole.

export const MAX_PASSAGE_LENGTH = 200;

// How much of the text stands before the match in a passage.
const PASSAGE_LEAD = 60;

// The stage that answers, for the blob whose key is in `keyField`, which of
// the patterns its text holds, as `doc[0].hits`. `doc` is empty when the field
// is null or the blob has no row.
export const textHitsStage = (
  keyField: string,
  patterns: readonly RegExp[],
): Document => ({
  $lookup: {
    from: "fileTexts",
    localField: keyField,
    foreignField: "key",
    pipeline: [
      {
        $project: {
          _id: 0,
          hits: patterns.map((regex) => ({
            $regexMatch: { input: "$text", regex },
          })),
        },
      },
    ],
    as: "doc",
  },
});

// The same for the tags the AI read in the blob, as `aiDoc[0].hits`.
export const insightHitsStage = (
  keyField: string,
  patterns: readonly RegExp[],
): Document => ({
  $lookup: {
    from: "fileInsights",
    localField: keyField,
    foreignField: "key",
    pipeline: [
      {
        $project: {
          _id: 0,
          hits: patterns.map((regex) => ({
            $anyElementTrue: [
              {
                $map: {
                  input: { $ifNull: ["$tags", []] },
                  as: "tag",
                  in: { $regexMatch: { input: "$$tag", regex } },
                },
              },
            ],
          })),
        },
      },
    ],
    as: "aiDoc",
  },
});

// The passages of the texts of these blobs: per pattern, the text around its
// first match, or null.
export const passagesPipeline = (
  keys: readonly string[],
  patterns: readonly RegExp[],
): Document[] => [
  { $match: { key: { $in: keys } } },
  {
    $project: {
      _id: 0,
      key: 1,
      passages: patterns.map((regex) => ({
        $let: {
          vars: { found: { $regexFind: { input: "$text", regex } } },
          in: {
            $cond: [
              { $eq: ["$$found", null] },
              null,
              {
                $substrCP: [
                  "$text",
                  { $max: [0, { $subtract: ["$$found.idx", PASSAGE_LEAD] }] },
                  MAX_PASSAGE_LENGTH,
                ],
              },
            ],
          },
        },
      })),
    },
  },
];

// A passage as a client gets it: one line of plain text, no control character,
// at most 200 characters and never a half one.
export function passageOf(raw: string): string | null {
  const line = raw.replace(/[\p{Cc}\s]+/gu, " ").trim();
  return Array.from(line).slice(0, MAX_PASSAGE_LENGTH).join("") || null;
}
