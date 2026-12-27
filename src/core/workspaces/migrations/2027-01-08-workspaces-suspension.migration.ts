import { defineMigration } from "@softistx/mongo/migrations";

// A workspace made before the platform console is not suspended and is on the
// default plan, frozen here on purpose.
export const workspacesSuspension = defineMigration({
  id: "2027-01-08-workspaces-suspension",
  async up({ db, session }) {
    const options = {
      ...(session && { session }),
      bypassDocumentValidation: true,
    };
    const rows = db.collection("workspaces");
    await rows.updateMany(
      { suspendedAt: { $exists: false } },
      { $set: { suspendedAt: null } },
      options,
    );
    await rows.updateMany(
      { plan: { $exists: false } },
      { $set: { plan: "FREE" } },
      options,
    );
  },
  // Nothing to undo: the fields stay, harmless to the older build.
  async down() {},
});
