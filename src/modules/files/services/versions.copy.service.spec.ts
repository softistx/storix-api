import { describe, expect, test } from "bun:test";
import { COPY, filesWorld } from "../../../../test/files.harness";
import { versionsArea } from "../../../../test/versions.harness";
import { recountStorage } from "./index";

const files = filesWorld();

describe("a copy and its first version", () => {
  test("a copy has its version 1 at once, holding the blob; the counters recount", async () => {
    const a = await versionsArea(files);
    const file = await a.add("a.txt", "one");
    const copied = await a.send(COPY, { ids: [file.id], parentId: a.root.id });
    expect(copied.errors).toBeUndefined();
    const [copy] = (copied.data?.["copyNodes"] ?? []) as { id: string }[];
    const node = await a.mongo.db.nodes.findFirst({ _id: copy?.id as never });
    expect(node?.currentVersionId).not.toBeNull();
    const rows = await a.mongo.db.versions.findMany({
      filter: { fileId: node?._id as never },
    });
    expect(rows.map((row) => [row.number, row.blobKey])).toEqual([
      [1, file.key],
    ]);
    const blob = await a.mongo.db.blobs.findFirst({ key: file.key });
    expect(blob?.refs).toBe(4);
    expect(await a.usage()).toMatchObject(await recountStorage(a.mongo));
    expect(await a.usage()).toMatchObject({ bytes: 3, files: 2 });
  });

  test("listing versions writes nothing", async () => {
    const a = await versionsArea(files);
    const file = await a.add("a.txt", "one");
    await a.mongo.db.versions.raw.deleteMany({});
    await a.mongo.db.nodes.raw.updateMany(
      {},
      { $set: { currentVersionId: null } },
    );
    expect(await a.versions(file.id)).toEqual([]);
    expect(await a.mongo.db.versions.raw.countDocuments({})).toBe(0);
    const blob = await a.mongo.db.blobs.findFirst({ key: file.key });
    expect(blob?.refs).toBe(2);
  });

  // The old API can still write a copy with no version while a deploy runs.
  test("a push on a file with no version 1 keeps the blob it replaces held", async () => {
    const a = await versionsArea(files);
    const file = await a.add("a.txt", "one");
    await a.mongo.db.versions.raw.deleteMany({});
    await a.mongo.db.nodes.raw.updateMany(
      {},
      { $set: { currentVersionId: null } },
    );
    await a.mongo.db.blobs.raw.updateOne(
      { key: file.key },
      { $set: { refs: 1 } },
    );
    await a.push(file.id, "twenty");
    expect((await a.versions(file.id)).map((v) => v.number)).toEqual([2, 1]);
    const blob = await a.mongo.db.blobs.findFirst({ key: file.key });
    expect(blob).toMatchObject({ refs: 1, releasedAt: null });
  });
});
