import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { connection } from "@/config/db";
import { versionsBackfill } from "./2027-01-11-versions-backfill.migration";

const run = (name: string) =>
  versionsBackfill.up({
    db: connection.client.db(name),
    client: connection.client,
    session: undefined,
  });

// A file of before: held once by its node, with no version row.
function file(key: string, extra: Record<string, unknown> = {}) {
  return {
    _id: new ObjectId(),
    type: "FILE",
    ownerId: "owner",
    blobKey: key,
    size: 3,
    mimeType: "text/plain",
    currentVersionId: null,
    ...extra,
  };
}

describe("versions backfill", () => {
  test("gives version 1 and one hold to every file without one, trashed too, once", async () => {
    const db = connection.client.db("storix_versions_backfill_spec");
    const live = file("k1");
    const trashed = file("k1", { trashedAt: new Date() });
    const space = file("k2", {
      ownerId: null,
      spaceId: "space",
      createdBy: "maker",
    });
    const current = file("k3", { currentVersionId: new ObjectId() });
    const folder = { _id: new ObjectId(), type: "FOLDER", blobKey: null };
    await db
      .collection("nodes")
      .insertMany([live, trashed, space, current, folder]);
    await db.collection("blobs").insertMany([
      { key: "k1", refs: 2 },
      { key: "k2", refs: 1 },
      { key: "k3", refs: 2 },
    ]);
    const state = async () => ({
      rows: (await db.collection("versions").find().toArray()).map((row) => [
        row["fileId"].toHexString(),
        row["number"],
        row["blobKey"],
        row["createdBy"],
      ]),
      refs: (
        await db.collection("blobs").find().sort({ key: 1 }).toArray()
      ).map((blob) => blob["refs"]),
    });
    await run("storix_versions_backfill_spec");
    const once = await state();
    expect(once.refs).toEqual([4, 2, 2]);
    expect(once.rows.sort()).toEqual(
      [
        [live._id.toHexString(), 1, "k1", "owner"],
        [trashed._id.toHexString(), 1, "k1", "owner"],
        [space._id.toHexString(), 1, "k2", "maker"],
      ].sort(),
    );
    const linked = await db.collection("nodes").findOne({ _id: live._id });
    expect(linked?.["currentVersionId"]).not.toBeNull();
    await run("storix_versions_backfill_spec");
    expect(await state()).toEqual(once);
  });

  test("a file that fails leaves nothing of it behind, and a run again finishes", async () => {
    const db = connection.client.db("storix_versions_backfill_crash_spec");
    const one = file("k1");
    const two = file("k2");
    await db.collection("nodes").insertMany([one, two]);
    await db.collection("blobs").insertMany([
      { key: "k1", refs: 1 },
      { key: "k2", refs: 1 },
    ]);
    // The hold on the second blob cannot be raised: its row and node must not
    // be written either.
    await db.command({
      collMod: "blobs",
      validator: { $or: [{ key: "k1" }, { refs: { $lte: 1 } }] },
    });
    await expect(run(db.databaseName)).rejects.toThrow();
    expect(await db.collection("versions").countDocuments({})).toBe(1);
    const left = await db.collection("nodes").findOne({ _id: two._id });
    expect(left?.["currentVersionId"]).toBeNull();
    await db.command({ collMod: "blobs", validator: {} });
    await run(db.databaseName);
    const refs = await db.collection("blobs").find().toArray();
    expect(refs.map((blob) => blob["refs"])).toEqual([2, 2]);
    expect(await db.collection("versions").countDocuments({})).toBe(2);
  });

  test("a database with no collections is left alone", async () => {
    await run("storix_versions_backfill_empty_spec");
    const db = connection.client.db("storix_versions_backfill_empty_spec");
    expect(await db.listCollections().toArray()).toEqual([]);
  });
});
