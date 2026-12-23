import { defineCollection } from "@softistx/mongo";
import { z } from "zod";

// What one scoped token has uploaded, in the workspace's database, under the
// hash of the token (never the token). The limits it was minted with are
// enforced here, in one conditional write per file.
export const tokenUploads = defineCollection({
  name: "tokenUploads",
  schema: z.object({
    _id: z.string().min(1),
    files: z.number().int().min(0).default(0),
    bytes: z.number().int().min(0).default(0),
    // The keys this token uploaded and has not added yet.
    keys: z.array(z.string()).default([]),
    // The token's expiry: nothing here is of use past it.
    expiresAt: z.date(),
  }),
  indexes: [
    {
      key: { expiresAt: 1 },
      expireAfterSeconds: 0,
      name: "token_uploads_ttl",
    },
  ],
});
