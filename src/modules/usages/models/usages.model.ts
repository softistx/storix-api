import { defineCollection, id, objectId } from "@softistx/mongo";
import { z } from "zod";

// Where a client app uses a file (plan §3.7), in the workspace's own database.
// `app` is the id of the app's binding, and (`refType`, `refId`) is the app's
// own reference to the thing that holds the file: one row per file and
// reference of an app. A move keeps the rows; a purge deletes them.
export const usages = defineCollection({
  name: "usages",
  schema: z.object({
    _id: id(),
    fileId: objectId(),
    app: z.string().min(1),
    refType: z.string().min(1).max(50),
    refId: z.string().min(1).max(200),
    label: z.string().min(1).max(200),
    url: z.string().max(2000).nullable().default(null),
  }),
  timestamps: true,
  indexes: [
    {
      key: { app: 1, refType: 1, refId: 1, fileId: 1 },
      unique: true,
      name: "usages_reference_unique",
    },
    { key: { fileId: 1 }, name: "usages_file" },
  ],
});
