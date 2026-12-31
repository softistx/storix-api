import { describe, expect, test } from "bun:test";
import { field } from "../../../../test/files.area";
import { picture } from "../../../../test/files.focal.harness";
import {
  ADD_VERSION,
  LIST,
  RESTORE,
  type VersionView,
} from "../../../../test/versions.harness";
import { cropsKeyOf } from "../rules";
import { cropsWorld, keysOf, move } from "./focal.crops.service.harness";

const { databaseOf, drain, files, jobs, twoOwners } = cropsWorld();

const POINT = { x: 0.9, y: 0.5 };

// The owner's picture with a focal point, then a new version over it.
async function replaced() {
  const { a, original, copy } = await twoOwners();
  const send = (query: string, variables: Record<string, unknown>) =>
    a.sendAs(a.users.owner, query, variables);
  await drain(a.workspace.id);
  await move(a, a.users.owner, original.id, POINT);
  await drain(a.workspace.id);
  const { key } = await keysOf(a, a.users.owner, original.id);
  const up = await files.upload(
    a.users.owner,
    a.workspace.id,
    picture(400, 200),
    "image/png",
  );
  const pushed = await send(ADD_VERSION, { fileId: original.id, key: up.key });
  expect(pushed.errors).toBeUndefined();
  await drain(a.workspace.id);
  const versions = field<{ versions: VersionView[] }>(
    await send(LIST, { id: original.id }),
    "node",
  ).versions;
  const first = versions.find((v) => v.number === 1);
  const restore = async () => {
    const restored = await send(RESTORE, {
      fileId: original.id,
      versionId: first?.id,
    });
    expect(restored.errors).toBeUndefined();
    return field<{ status: string }>(restored, "restoreFileVersion");
  };
  return { a, original, copy, key, restore };
}

const nodeOf = async (workspaceId: string, id: string) =>
  (await databaseOf(workspaceId)).db.nodes.findFirst({ _id: id as never });

describe("restoring a version keeps its focal point", () => {
  test("renditions and crops that exist are served at once, nothing queued", async () => {
    const { a, original, key, restore } = await replaced();
    expect((await nodeOf(a.workspace.id, original.id))?.focalPoint).toBeNull();
    expect((await restore()).status).toBe("READY");
    expect(jobs).toEqual([]);
    const node = await nodeOf(a.workspace.id, original.id);
    expect(node?.focalPoint).toEqual(POINT);
    expect(node?.cropsKey).toBe(cropsKeyOf(key, POINT));
    const db = await databaseOf(a.workspace.id);
    const [row] = await db.db.versions.findMany({
      filter: { fileId: node?._id as never },
      sort: { number: -1 },
      limit: 1,
    });
    expect(row?.focalPoint).toEqual(POINT);
  });

  test("crops that are gone are queued again for the point", async () => {
    const { a, original, key, restore } = await replaced();
    await files.ctx.bucket.delete({
      key: `workspaces/${a.workspace.id}/files/${cropsKeyOf(key, POINT)}/square`,
    });
    expect((await restore()).status).toBe("PROCESSING");
    expect(jobs.map((job) => job.focalPoint)).toEqual([POINT]);
    await drain(a.workspace.id);
    const node = await nodeOf(a.workspace.id, original.id);
    expect(node).toMatchObject({ status: "READY", focalPoint: POINT });
  });
});
