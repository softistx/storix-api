import { describe, expect, test } from "bun:test";
import { publicWorld } from "../../../../test/public.harness";

const world = publicWorld();

describe("browsing a token's folder", () => {
  test("lists files and folders apart, and searches below it only", async () => {
    const app = await world.app();
    const write = await world.token(app, { mode: "UPLOAD" });
    const sub = await world.folder(write, "sub");
    await world.add(write, "report.txt", "r", sub.id);
    const read = await world.token(app);
    const folders = await world.call(read, "publicFolders");
    expect(folders.data?.["publicFolders"].nodes).toEqual([
      expect.objectContaining({ name: "sub" }),
    ]);
    const found = await world.call(read, "publicSearch", { query: "report" });
    expect(found.data?.["publicSearch"].nodes).toEqual([
      expect.objectContaining({ name: "report.txt", parentId: sub.id }),
    ]);
  });
});
