import { defineMigration } from "@softistx/mongo/migrations";

// Names are stored composed (NFC, `checkName`) so the listing's search matches
// accented letters. This composes the ones recorded before; only names that
// differ are written, and nothing else of the node changes. The sibling index's
// collation already held the two forms equal, so no name can meet another.
export const nodesNamesNfc = defineMigration({
  id: "2026-12-22-nodes-names-nfc",
  // One write per name, each safe to run again.
  transaction: false,
  async up({ db }) {
    if ((await db.listCollections({ name: "nodes" }).toArray()).length === 0) {
      return;
    }
    const nodes = db.collection<{ name: string }>("nodes");
    for await (const node of nodes.find({}, { projection: { name: 1 } })) {
      const name = node.name.normalize("NFC");
      if (name !== node.name) {
        await nodes.updateOne({ _id: node._id }, { $set: { name } });
      }
    }
  },
  // The composed names read the same: nothing to undo.
  async down() {},
});
