import { expect, test } from "bun:test";
import { store, tenancy } from "@/config/tenancy";
import { clientOwner } from "@/core/clients";
import { workspacesMongo } from "@/core/workspaces";
import {
  filesMongo,
  recountStorage,
  retainVersions,
} from "@/modules/files/public";
import { clientsWorld } from "../../../../test/client-apps.harness";
import { ADD, type FileView } from "../../../../test/files.harness";
import { TRASH } from "../../../../test/trash.harness";
import { ADD_VERSION } from "../../../../test/versions.harness";
import { retainTrash } from "./retention.service";

// An app space's nodes belong to its binding (`client:<id>`), not to an account:
// both retention jobs settle them like a person's.
const files = clientsWorld();
const DAY = 86_400_000;

async function appSpace() {
  const { workspace, app } = await files.bound();
  const mongo = filesMongo(await store.databaseOf(workspace.id));
  const core = workspacesMongo(tenancy.core);
  const ask = async (query: string, variables: Record<string, unknown>) => {
    const result = await files.ask(
      app.clientId,
      workspace.id,
      query,
      variables,
    );
    expect(result.errors).toBeUndefined();
    return result.data;
  };
  const upload = async (body: string) => {
    const response = await files.machine(
      app.clientId,
      workspace.id,
      "/media/files",
      {
        method: "PUT",
        body,
        headers: {
          "content-type": "text/plain",
          "content-length": String(body.length),
        },
      },
    );
    expect(response.status).toBe(200);
    return ((await response.json()) as { key: string }).key;
  };
  const add = async (name: string, body: string): Promise<FileView> => {
    const input = { key: await upload(body), name, parentId: app.rootFolderId };
    return (await ask(ADD, { input }))?.["addFile"];
  };
  const push = async (fileId: string, body: string) =>
    ask(ADD_VERSION, { fileId, key: await upload(body) });
  // The workspace's counters, which must stay what a recount finds.
  const usage = async () => {
    const { usage } = await core.db.workspaces.getById(workspace.id);
    expect(usage).toMatchObject(await recountStorage(mongo));
    return usage;
  };
  return { id: workspace.id, app, mongo, core, ask, add, push, usage };
}

test("an app space's expired trash is purged, and its quota freed", async () => {
  const a = await appSpace();
  const old = await a.add("old.txt", "old one");
  const fresh = await a.add("new.txt", "new");
  await a.ask(TRASH, { ids: [old.id] });
  await a.ask(TRASH, { ids: [fresh.id] });
  const nodes = a.mongo.db.nodes.raw;
  await nodes.updateOne(
    { name: "old.txt" },
    { $set: { trashedAt: new Date(Date.now() - 40 * DAY) } },
  );
  expect((await nodes.findOne({ name: "old.txt" }))?.ownerId).toBe(
    clientOwner(a.app.id),
  );
  expect(await retainTrash(a.mongo, a.core, a.id)).toEqual({
    entries: 1,
    removed: 1,
    failed: 0,
  });
  expect(await nodes.findOne({ name: "old.txt" })).toBeNull();
  expect(await nodes.findOne({ name: "new.txt" })).not.toBeNull();
  expect(await a.usage()).toMatchObject({ bytes: 3, trashBytes: 3 });
});

test("an app space's old versions are dropped, except the current one", async () => {
  const a = await appSpace();
  const file = await a.add("a.txt", "v1");
  await a.push(file.id, "v2");
  await a.push(file.id, "v3");
  const report = await retainVersions(a.mongo, a.core, a.id, { max: 1 });
  expect(report).toEqual({ files: 1, removed: 2, failed: 0 });
  const left = await a.mongo.db.versions.raw.find({}).toArray();
  expect(left.map((v) => v.number)).toEqual([3]);
  expect(await a.usage()).toMatchObject({ bytes: 2, versionBytes: 0 });
});
