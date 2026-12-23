import { defineCollection, id, objectId } from "@softistx/mongo";
import { z } from "zod";

// `VIEW` previews and downloads; `DROP` uploads into a folder and reads nothing.
export const linkModes = ["VIEW", "DROP"] as const;

// A share link of a node, in the workspace's own database (plan §3.8). This row
// is the truth: a token opens the link only while its hash is the row's
// `tokenHash`, the row is not revoked and not expired. The plain token is never
// stored; `hint` keeps its last characters. `createdBy` made the link and
// `issuedBy` got its latest token: the link ends when either leaves the
// workspace.
export const links = defineCollection({
  name: "links",
  schema: z.object({
    _id: id(),
    nodeId: objectId(),
    mode: z.enum(linkModes),
    tokenHash: z.string().min(1),
    hint: z.string().min(1),
    label: z.string().max(100).nullable().default(null),
    passwordHash: z.string().nullable().default(null),
    expiresAt: z.date(),
    revokedAt: z.date().nullable().default(null),
    maxDownloads: z.number().int().positive().nullable().default(null),
    downloads: z.number().int().nonnegative().default(0),
    lastUsedAt: z.date().nullable().default(null),
    issuedBy: z.string().min(1),
    // A `DROP` link's caps and what it has received. A link made before drop
    // links has none of them.
    maxFiles: z.number().int().positive().nullable().optional(),
    maxBytes: z.number().positive().nullable().optional(),
    accept: z.array(z.string()).optional(),
    received: z
      .object({
        files: z.number().int().nonnegative(),
        bytes: z.number().nonnegative(),
      })
      .optional(),
  }),
  timestamps: true,
  actors: { type: z.string() },
  indexes: [
    { key: { nodeId: 1 }, name: "links_node" },
    { key: { createdBy: 1 }, name: "links_created_by" },
    { key: { issuedBy: 1 }, name: "links_issued_by" },
    { key: { expiresAt: 1 }, name: "links_expires" },
  ],
});
