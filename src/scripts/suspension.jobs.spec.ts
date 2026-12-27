import { describe, expect, test } from "bun:test";
import { store, tenancy } from "@/config/tenancy";
import { workspacesMongo } from "@/core/workspaces";
import { filesWorld } from "../../test/files.harness";
import { setSuspended } from "../../test/suspension";
import { trashArea } from "../../test/trash.harness";
import { retainAll, sweepAll } from "../modules/files/services";
import {
  afterGrace,
  area,
  later,
} from "../modules/files/services/sweep.harness";
import { retainTrashAll } from "../modules/trash/services/retention.service";

const files = filesWorld();
const DAY = 86_400_000;
const tomorrow = () => new Date(Date.now() + DAY);

// Only the spec's workspace is opened: the jobs see every active one.
const core = () => workspacesMongo(tenancy.core);

const only = (workspaceId: string) => (id: string) =>
  id === workspaceId
    ? store.databaseOf(id)
    : Promise.reject(new Error("not this spec's"));

const settled = (out: {
  done: { workspaceId: string }[];
  failed: { workspaceId: string }[];
}) => [...out.done, ...out.failed].map((entry) => entry.workspaceId);

describe("the jobs on a suspended workspace", () => {
  test("the trash and version retention delete nothing of it", async () => {
    const a = await trashArea(files);
    const gone = await files.addFile(a.owner, a.id, a.root.id, "a.txt", "a");
    const kept = await files.addFile(a.owner, a.id, a.root.id, "b.txt", "b");
    await a.push(kept.id, "second");
    await a.trash([gone]);
    const trash = () =>
      retainTrashAll(a.core(), only(a.id), { days: 0, now: tomorrow });
    const versions = () => retainAll(a.core(), only(a.id), { max: 1 });

    await setSuspended(a.id, true);
    expect(settled(await trash())).not.toContain(a.id);
    expect(settled(await versions())).not.toContain(a.id);
    expect(await a.trashed()).toHaveLength(1);
    expect(await a.versions(kept.id)).toHaveLength(2);

    await setSuspended(a.id, false);
    expect(settled(await trash())).toContain(a.id);
    expect(settled(await versions())).toContain(a.id);
    expect(await a.trashed()).toHaveLength(0);
    expect(await a.versions(kept.id)).toHaveLength(1);
  });

  test("the storage sweep deletes nothing of it", async () => {
    const a = await area(files);
    await a.stray();
    const stored = await a.keys();
    const sweep = async () => {
      const outs = [];
      for (const now of [later, afterGrace]) {
        outs.push(
          await sweepAll(core(), only(a.id), a.bucket, {
            now,
            log: () => {},
          }),
        );
      }
      return outs.flatMap(settled);
    };

    await setSuspended(a.id, true);
    expect(await sweep()).not.toContain(a.id);
    expect(await a.keys()).toEqual(stored);

    await setSuspended(a.id, false);
    expect(await sweep()).toContain(a.id);
    expect(await a.keys()).toEqual([]);
  });
});
