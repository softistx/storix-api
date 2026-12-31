import { describe, expect, test } from "bun:test";
import { RESTORE, TRASH } from "../../../../test/trash.harness";
import { cropsKeyOf } from "../rules";
import { cropsWorld, keysOf, move } from "./focal.crops.service.harness";

const { databaseOf, drain, files, twoOwners } = cropsWorld();

describe("a focal point and a trashed copy", () => {
  test("the copy keeps its point, and serves its crops once restored", async () => {
    const { a, original, copy } = await twoOwners();
    const point = { x: 0.95, y: 0.5 };
    await drain(a.workspace.id);
    await move(a, a.users.editor, copy.id, point);
    await move(a, a.users.owner, original.id, point);
    await drain(a.workspace.id);
    const db = await databaseOf(a.workspace.id);
    // A second copy in the owner's own tree: it follows the file while live.
    const own = await a.sendAs(
      a.users.owner,
      "mutation($ids: [ID!]!, $parentId: ID!) { copyNodes(ids: $ids, parentId: $parentId) { id } }",
      { ids: [original.id], parentId: a.folder.id },
    );
    expect(own.errors).toBeUndefined();
    const [twin] = (own.data?.["copyNodes"] ?? []) as { id: string }[];
    const id = twin?.id as string;
    const trashed = await a.sendAs(a.users.owner, TRASH, { ids: [id] });
    expect(trashed.errors).toBeUndefined();
    await move(a, a.users.owner, original.id, { x: 0.1, y: 0.5 });
    await drain(a.workspace.id);
    const node = await db.db.nodes.findFirst({ _id: id as never });
    expect(node?.focalPoint).toEqual(point);
    const restored = await a.sendAs(a.users.owner, RESTORE, { ids: [id] });
    expect(restored.errors).toBeUndefined();
    const keys = await keysOf(a, a.users.owner, id);
    expect(keys.cropsKey).toBe(cropsKeyOf(keys.key, point));
    const served = await files.call(
      a.users.owner,
      a.workspace.id,
      `/media/files/${keys.cropsKey}/square`,
    );
    expect(served.status).toBe(200);
  });
});
