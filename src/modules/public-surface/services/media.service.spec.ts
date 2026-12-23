import { describe, expect, test } from "bun:test";
import { publicWorld } from "../../../../test/public.harness";

const world = publicWorld();

describe("reading a key with a token", () => {
  test("holds for a file of its folder only, and for no other app", async () => {
    const app = await world.app();
    const write = await world.token(app, { mode: "UPLOAD" });
    const file = await world.add(write, "a.txt", "one");
    expect((await world.read(write, file.key)).status).toBe(200);
    const other = await world.token(await world.app());
    expect((await world.read(other, file.key)).status).toBe(404);
    const unrecorded = await world.keyOf(write, "two");
    expect((await world.read(write, unrecorded)).status).toBe(404);
  });
});
