import { defineMigration } from "@softistx/mongo/migrations";

// Workspaces that existed before their pictures have neither a logo nor an
// icon. The validator may still be the previous one when this runs, so the
// write is not validated against it. A workspace that has a field keeps it.
export const workspacesIcon = defineMigration({
  id: "2027-01-09-workspaces-icon",
  async up({ db, session }) {
    const options = {
      ...(session && { session }),
      bypassDocumentValidation: true,
    };
    const rows = db.collection("workspaces");
    for (const field of ["logoKey", "iconName"]) {
      await rows.updateMany(
        { [field]: { $exists: false } },
        { $set: { [field]: null } },
        options,
      );
    }
  },
  // The data may since have been edited: nothing to undo.
  async down() {},
});
