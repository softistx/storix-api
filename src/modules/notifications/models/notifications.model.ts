import { defineCollection, id, objectId } from "@softistx/mongo";
import { z } from "zod";

// The highest quota threshold a workspace has been told about (0, 85 or 95):
// a notification is made once per crossing, and the mark is lowered when the
// usage falls back under the threshold, so a later crossing tells again.
export const quotaMarks = defineCollection({
  name: "quotaMarks",
  schema: z.object({
    _id: id(),
    workspaceId: objectId(),
    level: z.number().int(),
  }),
  timestamps: true,
  indexes: [
    {
      key: { workspaceId: 1 },
      unique: true,
      name: "quotaMarks_workspace_unique",
    },
  ],
});
