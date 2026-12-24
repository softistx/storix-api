import { defineMigration } from "@softistx/mongo/migrations";

// A workspace made before the AI settings gets their defaults (off), frozen
// here on purpose.
export const workspacesAiSettings = defineMigration({
  id: "2027-01-07-workspaces-ai-settings",
  async up({ db, session }) {
    const options = {
      ...(session && { session }),
      bypassDocumentValidation: true,
    };
    const rows = db.collection("workspaces");
    await rows.updateMany(
      { "settings.aiEnabled": { $exists: false } },
      { $set: { "settings.aiEnabled": false } },
      options,
    );
    await rows.updateMany(
      { "settings.aiMonthlyFiles": { $exists: false } },
      { $set: { "settings.aiMonthlyFiles": 500 } },
      options,
    );
  },
  // Nothing to undo: the fields stay, harmless to the older build.
  async down() {},
});
