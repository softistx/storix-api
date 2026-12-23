import { describe, expect, test } from "bun:test";
import { toObjectId } from "@softistx/mongo";
import { tenancy } from "@/config/tenancy";
import { workspacesMongo } from "@/core/workspaces";
import { publicWorld } from "../../../../test/public.harness";

const world = publicWorld();

// An UPLOAD token with the given limits, and its files as they are listed.
async function limited(limits: Record<string, unknown>) {
  const app = await world.app();
  const token = await world.token(app, { mode: "UPLOAD", ...limits });
  const usage = async () => {
    const answer = await world.call(token, "publicStorage");
    const { usedFiles, usedBytes } = answer.data?.["publicStorage"] ?? {};
    return [usedFiles, usedBytes];
  };
  return { app, token, usage };
}

// Adds every key at once; how many went through.
async function race(token: string, keys: string[]) {
  const answers = await Promise.all(
    keys.map((key, i) =>
      world.call(token, "publicAddFile", { key, name: `f${i}` }),
    ),
  );
  return answers.filter((answer) => answer.data).length;
}

describe("a token's limits", () => {
  test("hold under concurrent adds: files", async () => {
    const { token, usage } = await limited({ maxFiles: 2 });
    const keys: string[] = [];
    for (const body of ["a", "b", "c", "d"]) {
      keys.push(await world.keyOf(token, body));
    }
    expect(await race(token, keys)).toBe(2);
    expect(await usage()).toEqual([2, 2]);
    expect((await world.upload(token, "e")).status).toBe(409);
  });

  test("hold under concurrent adds: bytes", async () => {
    const { token, usage } = await limited({ maxBytes: 10 });
    const keys: string[] = [];
    for (const body of ["aaaa", "bbbb", "cccc", "dddd"]) {
      keys.push(await world.keyOf(token, body));
    }
    expect(await race(token, keys)).toBe(2);
    expect(await usage()).toEqual([2, 8]);
  });

  test("give the place back when the add fails", async () => {
    const { app, token, usage } = await limited({ maxFiles: 1 });
    const key = await world.keyOf(token, "ab");
    const quota = (quotaBytes: number) =>
      workspacesMongo(tenancy.core).db.workspaces.raw.updateOne(
        { _id: toObjectId(app.workspace.id) },
        { $set: { quotaBytes } },
      );
    await quota(1);
    const failed = await world.call(token, "publicAddFile", { key, name: "a" });
    expect(failed.data).toBeNull();
    expect(await usage()).toEqual([0, 0]);
    await quota(1024);
    await world.add(token, "b", "ab");
    expect(await usage()).toEqual([1, 2]);
  });

  test("refuse a type the token does not accept", async () => {
    const { token } = await limited({ accept: ["image/*"] });
    expect((await world.upload(token, "text")).status).toBe(415);
  });
});
