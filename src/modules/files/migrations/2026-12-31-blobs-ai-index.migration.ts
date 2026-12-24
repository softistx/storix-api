import { defineMigration } from "@softistx/mongo/migrations";

// The index the AI backfill reads by (`blobs_ai`): the blobs the AI job had no
// say on. No document changes: a missing `aiAt` is what it looks for.
export const blobsAiIndex = defineMigration({
  id: "2026-12-31-blobs-ai-index",
  transaction: false,
  async up({ db }) {
    const [blobs] = await db.listCollections({ name: "blobs" }).toArray();
    if (!blobs) return;
    const indexes = await db.collection("blobs").listIndexes().toArray();
    if (indexes.some((index) => index.name === "blobs_ai")) return;
    await db
      .collection("blobs")
      .createIndex({ aiAt: 1, _id: 1 }, { name: "blobs_ai" });
  },
  async down() {},
});
