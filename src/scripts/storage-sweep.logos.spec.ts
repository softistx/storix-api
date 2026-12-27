import { describe, expect, spyOn, test } from "bun:test";
import { ObjectId } from "mongodb";
import { tenancy } from "@/config/tenancy";
import { mediaWorld } from "../core/storage/storage.media.harness";
import { logoPrefix, workspacesMongo } from "../core/workspaces";
import type { SweepBucket } from "../modules/files/public";
import { sweepLogos } from "./storage-sweep.logos";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const UPDATE =
  "mutation($key: String) { updateWorkspace(input: { logoKey: $key }) { logoKey } }";
const later = () => new Date(Date.now() + 2 * 60 * 60_000);

const { state, put, fetchObject } = mediaWorld();

async function logo() {
  const res = await put(
    state.wsA.owner,
    state.wsA.id,
    PNG,
    "image/png",
    "logos",
  );
  return ((await res.json()) as { key: string }).key;
}
const stored = (key: string) =>
  fetchObject(`${logoPrefix(state.wsA.id)}${key}`);
const sweep = (now: () => Date, bucket?: SweepBucket) =>
  sweepLogos(
    workspacesMongo(tenancy.core),
    bucket ?? (state.bucket as unknown as SweepBucket),
    now,
  );
const suspend = (suspendedAt: Date | null) =>
  workspacesMongo(tenancy.core).db.workspaces.raw.updateOne(
    { _id: new ObjectId(state.wsA.id) },
    { $set: { suspendedAt } },
  );

describe("the logo sweep", () => {
  test("removes old logos nobody shows, keeps the one in use and recent ones", async () => {
    const shown = await logo();
    await state.w.send(state.wsA.owner, UPDATE, {
      workspace: state.wsA.id,
      variables: { key: shown },
    });
    const spare = await logo();
    expect((await sweep(() => new Date())).removed).toBe(0);
    expect(await stored(spare)).toBe(200);

    await suspend(new Date());
    expect((await sweep(later)).removed).toBe(0);
    await suspend(null);

    const log = spyOn(console, "error").mockImplementation(() => {});
    const refusing: SweepBucket = {
      list: (input) => (state.bucket as unknown as SweepBucket).list(input),
      delete: async () => {
        throw new Error("down");
      },
    };
    expect(await sweep(later, refusing)).toEqual({
      removed: 0,
      failed: 1,
      failedWorkspaces: 0,
    });
    log.mockRestore();

    expect((await sweep(later)).removed).toBe(1);
    expect(await stored(spare)).toBe(404);
    expect(await stored(shown)).toBe(200);
  });
});
