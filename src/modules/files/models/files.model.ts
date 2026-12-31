import { defineCollection, id, objectId } from "@softistx/mongo";
import { z } from "zod";
import { FILE_SCANS } from "../rules/scan.rules";

// One stored object of the `files` kind, recorded once (plan §3.3). `key` is
// the media key (`workspaces/<id>/files/<key>` in the bucket); `size` and
// `mimeType` are the storage's, never the caller's. `refs` counts the nodes
// (and, later, versions and copies) that hold the object: a copy shares the
// blob, and the orphan sweep removes it once `refs` is 0 (`releasedAt` is
// set for E3 to use).
export const blobs = defineCollection({
  name: "blobs",
  schema: z.object({
    _id: id(),
    key: z.string().min(1),
    size: z.number().int().nonnegative(),
    mimeType: z.string().min(1),
    refs: z.number().int().nonnegative().default(1),
    releasedAt: z.date().nullable().default(null),
    // The keys the blob's crops are stored under besides its own, one per
    // focal point they were made for (`cropsKeyOf`): the sweep and the read
    // check map them back to the blob.
    crops: z.array(z.string()).optional(),
    // When the blob's text was read (or found unreadable, or given up on);
    // missing until then, which is what the backfill looks for.
    textAt: z.date().optional(),
    // When the AI job had its say on the blob (analysed, or nothing to send);
    // missing until then, which is what the AI backfill looks for.
    aiAt: z.date().optional(),
    // What the virus scan said; missing for a blob it never saw.
    scan: z.enum(FILE_SCANS).optional(),
    // The account that uploaded the object, when an account did: the only one
    // that opens it while the scan is `PENDING`.
    uploadedBy: z.string().min(1).optional(),
  }),
  timestamps: true,
  indexes: [
    { key: { crops: 1 }, name: "blobs_crops" },
    // A key is recorded once: a second `addFile` of it is refused.
    { key: { key: 1 }, unique: true, name: "blobs_key_unique" },
    { key: { refs: 1, releasedAt: 1 }, name: "blobs_released" },
    { key: { textAt: 1, _id: 1 }, name: "blobs_text" },
    { key: { aiAt: 1, _id: 1 }, name: "blobs_ai" },
    {
      key: { scan: 1, _id: 1 },
      partialFilterExpression: { scan: { $exists: true } },
      name: "blobs_scan",
    },
  ],
});

// What the scan said of an upload not recorded yet, until the blob takes it
// (`recordBlob`, which deletes the row). A row never recorded expires long
// after the sweep has removed its object.
export const uploadScans = defineCollection({
  name: "uploadScans",
  schema: z.object({
    _id: id(),
    key: z.string().min(1),
    scan: z.enum(FILE_SCANS),
  }),
  timestamps: true,
  indexes: [
    { key: { key: 1 }, unique: true, name: "uploadScans_key_unique" },
    {
      key: { createdAt: 1 },
      expireAfterSeconds: 30 * 24 * 60 * 60,
      name: "uploadScans_expiry",
    },
  ],
});

// The text of one blob, what the search reads of a file's content. A blob never
// changes, so neither does its text: nodes, versions and copies that share the
// blob share the row. The sweep removes it with the blob. Never on a node.
export const fileTexts = defineCollection({
  name: "fileTexts",
  schema: z.object({
    _id: id(),
    key: z.string().min(1),
    // `none`: there is nothing to read; `failed`: every attempt failed.
    status: z.enum(["extracted", "none", "failed"]),
    // At most `MAX_TEXT_BYTES` of UTF-8; empty unless `extracted`.
    text: z.string(),
    truncated: z.boolean(),
    // `ai`: the text is the OCR of the AI job, not the file's own.
    origin: z.enum(["ai"]).optional(),
  }),
  timestamps: true,
  indexes: [{ key: { key: 1 }, unique: true, name: "fileTexts_key_unique" }],
});

// A member's favourite: one document per account and node (plan §3.3), made
// by `setStarred`. The node is whichever of the caller's tree it names;
// whether it still counts (live, still readable) is decided when the list is
// read, so a trash or an unshare needs no write here. `createdAt` is when it
// was starred, the order of the list.
export const stars = defineCollection({
  name: "stars",
  schema: z.object({
    _id: id(),
    accountId: z.string().min(1),
    nodeId: objectId(),
  }),
  timestamps: true,
  indexes: [
    { key: { accountId: 1, nodeId: 1 }, unique: true, name: "stars_unique" },
    { key: { accountId: 1, createdAt: -1, _id: -1 }, name: "stars_listing" },
    { key: { nodeId: 1 }, name: "stars_node" },
  ],
});

// A file a member opened or uploaded lately: one document per account and
// file, `at` the last time. Capped at `MAX_RECENTS` per account when one is
// recorded (`services/recents.service.ts`).
export const recents = defineCollection({
  name: "recents",
  schema: z.object({
    _id: id(),
    accountId: z.string().min(1),
    nodeId: objectId(),
    at: z.date(),
  }),
  indexes: [
    { key: { accountId: 1, nodeId: 1 }, unique: true, name: "recents_unique" },
    { key: { accountId: 1, at: -1, _id: -1 }, name: "recents_listing" },
    { key: { nodeId: 1 }, name: "recents_node" },
  ],
});

// One version of a file (plan §3.3): the blob the file held from this `number`
// on. Numbers count from 1 per file with no gap (they are taken in the
// transaction that records the version, under the tree lock) and are never
// reused after a delete. The row holds one `blobs.refs` of its blob, as the
// node holds one of the current blob. `restoredFrom` is the number of the
// version a restore copied; `createdBy` the account that made it.
export const versions = defineCollection({
  name: "versions",
  schema: z.object({
    _id: id(),
    fileId: objectId(),
    number: z.number().int().positive(),
    blobKey: z.string().min(1),
    size: z.number().int().nonnegative(),
    mimeType: z.string().min(1),
    createdBy: z.string().min(1),
    note: z.string().nullable().default(null),
    restoredFrom: z.number().int().positive().nullable().default(null),
    // The focal point the file had while this version was current, written when
    // another version replaces it: a restore puts it back. Null is the centre.
    focalPoint: z
      .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
      .nullable()
      .default(null),
  }),
  timestamps: true,
  indexes: [
    { key: { fileId: 1, number: 1 }, unique: true, name: "versions_number" },
    { key: { blobKey: 1 }, name: "versions_blob" },
    { key: { createdAt: 1 }, name: "versions_created" },
  ],
});

// The lease of the storage sweep: at most one document per workspace database
// (`_id` "sweep"), held until `until` by the run named `heldBy`. A crashed
// sweep leaves it to expire; no index beyond `_id` is needed.
export const sweepLocks = defineCollection({
  name: "sweepLocks",
  schema: z.object({
    _id: z.literal("sweep"),
    heldBy: z.string().min(1),
    until: z.date(),
  }),
});

// What the AI said of a blob (plan §3.10): sanitised, never merged into the
// user's tags. `failed`: a second try could not help.
export const fileInsights = defineCollection({
  name: "fileInsights",
  schema: z.object({
    _id: id(),
    key: z.string().min(1),
    status: z.enum(["done", "failed"]),
    tags: z.array(z.string()),
    description: z.string(),
    language: z.string(),
  }),
  timestamps: true,
  indexes: [{ key: { key: 1 }, unique: true, name: "fileInsights_key_unique" }],
});

// The AI budget of one UTC month: the files analysed and the tokens spent.
export const aiUsage = defineCollection({
  name: "aiUsage",
  schema: z.object({
    _id: id(),
    month: z.string(),
    files: z.number().int(),
    inputTokens: z.number().int(),
    outputTokens: z.number().int(),
  }),
  timestamps: true,
  indexes: [{ key: { month: 1 }, unique: true, name: "aiUsage_month_unique" }],
});
