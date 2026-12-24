import type { FilesMongo } from "../models";
import { type Insight, textResult } from "../utils";

export async function markAnalysed(mongo: FilesMongo, key: string) {
  return mongo.db.blobs.raw.updateOne({ key }, { $set: { aiAt: new Date() } });
}

// The OCR text, in the blob's text row so that content search reads it, unless
// the file has a text of its own.
async function saveOcr(mongo: FilesMongo, key: string, text: string) {
  const read = textResult(text, false);
  if (read.status !== "extracted") return;
  const now = new Date();
  const own = await mongo.db.fileTexts.findFirst({ key });
  if (own?.status === "extracted") return;
  await mongo.db.fileTexts.raw.updateOne(
    { key },
    {
      $set: { ...read, origin: "ai" as const, updatedAt: now },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true },
  );
}

// Writes what the model said of the blob (`null`: it could not) and marks it.
// A blob the sweep removed meanwhile keeps no row.
export async function saveInsight(
  mongo: FilesMongo,
  key: string,
  insight: Insight | null,
) {
  const now = new Date();
  await mongo.db.fileInsights.raw.updateOne(
    { key },
    {
      $set: {
        status: insight ? ("done" as const) : ("failed" as const),
        tags: insight?.tags ?? [],
        description: insight?.description ?? "",
        language: insight?.language ?? "",
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true },
  );
  if (insight) await saveOcr(mongo, key, insight.text);
  const marked = await markAnalysed(mongo, key);
  if (marked.matchedCount === 0) {
    await mongo.db.fileInsights.raw.deleteOne({ key });
    await mongo.db.fileTexts.raw.deleteOne({ key });
  }
}

// What the model said of those blobs, by key; a blob it failed on has none.
export async function readInsights(
  mongo: FilesMongo,
  keys: readonly string[],
): Promise<Map<string, { tags: string[]; description: string }>> {
  if (keys.length === 0) return new Map();
  const rows = await mongo.db.fileInsights.findMany({
    filter: { key: { $in: [...keys] }, status: "done" },
  });
  return new Map(
    rows.map(({ key, tags, description }) => [key, { tags, description }]),
  );
}
