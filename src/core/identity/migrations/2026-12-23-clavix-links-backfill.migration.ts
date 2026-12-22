import { clavixEnv } from "@softistx/alxia-clavix/env";
import { defineMigration } from "@softistx/mongo/migrations";

const BATCH = 500;

// Links every existing account to the subject of the same id under the
// configured issuer: an account imported into the provider keeps its id as its
// subject. Inserts only, so a second run writes nothing and a link already
// there is kept. It deletes and re-keys nothing.
//
// Without CLAVIX_ISSUER it throws in production (it must not count as applied
// before the provider is set up) and writes nothing elsewhere.
export const clavixLinksBackfill = defineMigration({
  id: "2026-12-23-clavix-links-backfill",
  // Idempotent, and too large for one transaction.
  transaction: false,
  async up({ db }) {
    const production = Bun.env["NODE_ENV"] === "production";
    const { issuer } = clavixEnv({ source: Bun.env, production });
    if (!issuer) {
      if (production) {
        throw new Error("CLAVIX_ISSUER is required to link the accounts");
      }
      console.warn("CLAVIX_ISSUER is not set: no account was linked");
      return;
    }

    const accounts = db
      .collection<{ _id: string }>("users")
      .find({ type: "user" }, { projection: { _id: 1 } });
    const links = db.collection("clavixLinks");
    const now = new Date();
    let batch: string[] = [];
    const write = async () => {
      if (batch.length === 0) return;
      await links.bulkWrite(
        batch.map((accountId) => ({
          updateOne: {
            filter: { issuer, subject: accountId },
            update: {
              $setOnInsert: { accountId, createdAt: now, updatedAt: now },
            },
            upsert: true,
          },
        })),
        { ordered: false },
      );
      batch = [];
    };

    for await (const account of accounts) {
      batch.push(account._id);
      if (batch.length === BATCH) await write();
    }
    await write();
  },
  // The links stay: an older build does not read them.
  async down() {},
});
