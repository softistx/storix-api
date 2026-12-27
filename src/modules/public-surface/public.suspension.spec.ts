import { describe, expect, test } from "bun:test";
import { publicWorld } from "../../../test/public.harness";
import { setSuspended } from "../../../test/suspension";

const world = publicWorld();

describe("the public surface of a suspended workspace", () => {
  test("reads with a token and refuses every write", async () => {
    const app = await world.app();
    const read = await world.token(app);
    const write = await world.token(app, { mode: "UPLOAD" });
    const added = await world.add(write, "a.txt", "hello");
    await setSuspended(app.workspace.id, true);

    expect((await world.call(read, "publicNodes")).status).toBe(200);
    expect((await world.read(read, added.key)).status).toBe(200);
    const folder = await world.call(write, "publicCreateFolder", { name: "d" });
    expect([folder.status, folder.code]).toEqual([
      403,
      "workspaces.errors.suspended",
    ]);
    expect((await world.upload(write, "x")).status).toBe(403);

    await setSuspended(app.workspace.id, false);
    expect((await world.upload(write, "x")).status).toBe(200);
  });
});
