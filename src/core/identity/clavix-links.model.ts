import { defineCollection, id } from "@softistx/mongo";
import { z } from "zod";

// Which account a person of the identity provider is, in the core database.
// The key is (`issuer`, `subject`): a subject is only unique within its
// issuer, and nothing assumes it equals the account id.
export const clavixLinks = defineCollection({
  name: "clavixLinks",
  schema: z.object({
    _id: id(),
    issuer: z.string().min(1),
    subject: z.string().min(1),
    accountId: z.string().min(1),
  }),
  timestamps: true,
  indexes: [
    {
      key: { issuer: 1, subject: 1 },
      unique: true,
      name: "clavixLinks_issuer_subject_unique",
    },
  ],
});
