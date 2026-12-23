import { defineMigration } from "@softistx/mongo/migrations";

// A workspace made before the share link policy existed gets its defaults,
// frozen here on purpose.
export const workspacesLinkPolicy = defineMigration({
  id: "2026-12-30-workspaces-link-policy",
  async up({ db, session }) {
    const options = {
      ...(session && { session }),
      bypassDocumentValidation: true,
    };
    const rows = db.collection("workspaces");
    await rows.updateMany(
      { "settings.linkMaxDays": { $exists: false } },
      { $set: { "settings.linkMaxDays": 365 } },
      options,
    );
    await rows.updateMany(
      { "settings.linkPasswordRequired": { $exists: false } },
      { $set: { "settings.linkPasswordRequired": false } },
      options,
    );
  },
  // Nothing to undo: the fields stay, harmless to the older build.
  async down() {},
});
