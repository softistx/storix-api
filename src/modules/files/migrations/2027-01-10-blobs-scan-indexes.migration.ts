import { defineMigration } from "@softistx/mongo/migrations";

// The indexes of the virus scan: the blobs by their state (the rescan and the
// listings that leave the blocked ones out) and the uploads not recorded yet,
// which expire by themselves. Keep in step with `models/files.model.ts`.
const INDEXES = [
  {
    collection: "blobs",
    name: "blobs_scan",
    key: { scan: 1, _id: 1 },
    options: { partialFilterExpression: { scan: { $exists: true } } },
  },
  {
    collection: "uploadScans",
    name: "uploadScans_key_unique",
    key: { key: 1 },
    options: { unique: true },
  },
  {
    collection: "uploadScans",
    name: "uploadScans_expiry",
    key: { createdAt: 1 },
    options: { expireAfterSeconds: 30 * 24 * 60 * 60 },
  },
] as const;

export const blobsScanIndexes = defineMigration({
  id: "2027-01-10-blobs-scan-indexes",
  // An index build cannot run in a transaction.
  transaction: false,
  async up({ db }) {
    // A workspace database with no `blobs` yet is built by the sync.
    if ((await db.listCollections({ name: "blobs" }).toArray()).length === 0) {
      return;
    }
    for (const { collection, name, key, options } of INDEXES) {
      const made = await db.listCollections({ name: collection }).toArray();
      const target = db.collection(collection);
      if (made.length > 0) {
        const existing = await target.indexes();
        if (existing.some((index) => index.name === name)) continue;
      }
      await target.createIndex(key, { name, ...options });
    }
  },
  // The indexes stay: dropping them would only slow the reads.
  async down() {},
});
