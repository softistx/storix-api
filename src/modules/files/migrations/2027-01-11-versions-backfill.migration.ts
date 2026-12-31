import { defineMigration } from "@softistx/mongo/migrations";
import { type ClientSession, type Db, type Document, ObjectId } from "mongodb";

// Every file has its version 1 from its upload or its copy, and reading the
// versions writes nothing: a file recorded before versions existed, or copied
// since, gets its row here, trashed ones too. The row holds the blob once
// more. A file's row, node and hold are written in one transaction, and a file
// that has a current version is left alone: a run stopped midway is run again.
export const versionsBackfill = defineMigration({
  id: "2027-01-11-versions-backfill",
  // One transaction per file, not one for the workspace.
  transaction: false,
  async up({ db, client }) {
    if ((await db.listCollections({ name: "nodes" }).toArray()).length === 0) {
      return;
    }
    const files = db.collection("nodes").find(unversioned, {
      projection: { _id: 1 },
      sort: { _id: 1 },
    });
    await client.withSession(async (session) => {
      for await (const { _id } of files) {
        await session.withTransaction(() => backfill(db, session, _id));
      }
    });
  },
  // The rows are the files' history from then on: nothing to undo.
  async down() {},
});

const unversioned = {
  type: "FILE",
  currentVersionId: null,
  blobKey: { $type: "string" },
} satisfies Document;

async function backfill(db: Db, session: ClientSession, _id: ObjectId) {
  const nodes = db.collection("nodes");
  // Read again inside the transaction: the old API may still be serving.
  const file = await nodes.findOne({ ...unversioned, _id }, { session });
  if (!file) return;
  const row = new ObjectId();
  const at = new Date();
  await db.collection("versions").insertOne(
    {
      _id: row,
      fileId: _id,
      number: 1,
      blobKey: file["blobKey"],
      size: file["size"] ?? 0,
      mimeType: file["mimeType"] ?? "application/octet-stream",
      createdBy: file["ownerId"] ?? file["createdBy"] ?? file["spaceId"],
      note: null,
      restoredFrom: null,
      focalPoint: null,
      createdAt: at,
      updatedAt: at,
    },
    { session },
  );
  await nodes.updateOne(
    { _id },
    { $set: { currentVersionId: row } },
    { session },
  );
  await db
    .collection("blobs")
    .updateOne({ key: file["blobKey"] }, { $inc: { refs: 1 } }, { session });
}
