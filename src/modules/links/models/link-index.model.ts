import { defineCollection, id } from "@softistx/mongo";
import { z } from "zod";

// Which workspace a token belongs to, in the core database: a visitor has no
// workspace to name. It holds the token's hash only, and names the link; the
// link's own row decides whether the token still opens it.
export const linkIndex = defineCollection({
  name: "linkIndex",
  schema: z.object({
    _id: id(),
    tokenHash: z.string().min(1),
    workspaceId: z.string().min(1),
    linkId: z.string().min(1),
  }),
  timestamps: true,
  indexes: [
    {
      key: { tokenHash: 1 },
      unique: true,
      name: "link_index_token_unique",
    },
    { key: { workspaceId: 1, linkId: 1 }, name: "link_index_link" },
  ],
});
