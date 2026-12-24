import type { FilesMongo } from "../models";
import { passagesPipeline } from "../utils";

// The passages of the texts of these blobs, by key. The caller has already
// checked that whoever asks can read a file holding each of them.
export async function readPassages(
  mongo: FilesMongo,
  keys: readonly string[],
  patterns: readonly RegExp[],
): Promise<Map<string, (string | null)[]>> {
  if (keys.length === 0) return new Map();
  const rows = await mongo.db.fileTexts.aggregateRead<{
    key: string;
    passages: (string | null)[];
  }>(passagesPipeline(keys, patterns));
  return new Map(rows.map((row) => [row.key, row.passages]));
}
