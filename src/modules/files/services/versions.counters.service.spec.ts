import { describe, expect, test } from "bun:test";
import { filesWorld } from "../../../../test/files.harness";
import { trashArea } from "../../../../test/trash.harness";
import { RESTORE } from "../../../../test/versions.harness";
import { recountStorage } from "./index";

const files = filesWorld();

async function twice() {
  const a = await trashArea(files);
  const file = await a.add("a.txt", "one");
  await a.push(file.id, "twenty");
  return { a, file };
}

describe("versions, the trash and the counters", () => {
  test("after a restore of a version the counters equal a recount", async () => {
    const { a, file } = await twice();
    const v1 = (await a.versions(file.id)).find((v) => v.number === 1);
    const done = await a.send(RESTORE, { fileId: file.id, versionId: v1?.id });
    expect(done.errors).toBeUndefined();
    expect(await a.usage()).toMatchObject(await recountStorage(a.mongo));
  });

  test("after a trash the counters equal a recount", async () => {
    const { a, file } = await twice();
    expect((await a.trash([file])).errors).toBeUndefined();
    expect(await a.usage()).toMatchObject(await recountStorage(a.mongo));
    expect(await a.usage()).toMatchObject({ bytes: 9, trashBytes: 6 });
  });

  test("an old version's key of a trashed file is refused", async () => {
    const { a, file } = await twice();
    const get = () => files.call(a.owner, a.id, `/media/files/${file.key}`);
    expect((await get()).status).toBe(200);
    await a.trash([file]);
    expect((await get()).status).toBe(404);
  });
});
