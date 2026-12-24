import { defineMigration } from "@softistx/mongo/migrations";

// The index the text backfill reads by (`blobs_text`): the blobs no extraction
// marked yet. No document changes: a missing `textAt` is what it looks for.
export const blobsTextIndex = defineMigration({
  id: "2026-12-23-blobs-text-index",
  transaction: false,
  async up({ db }) {
    const [blobs] = await db.listCollections({ name: "blobs" }).toArray();
    if (!blobs) return;
    const indexes = await db.collection("blobs").listIndexes().toArray();
    if (indexes.some((index) => index.name === "blobs_text")) return;
    await db
      .collection("blobs")
      .createIndex({ textAt: 1, _id: 1 }, { name: "blobs_text" });
  },
  async down() {},
});
