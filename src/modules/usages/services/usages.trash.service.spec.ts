import { describe, expect, test } from "bun:test";
import { REVOKE } from "../../../../test/client-apps.harness";
import {
  FILE_USAGES,
  TRASH_FORCE,
  usagesWorld,
} from "../../../../test/usages.harness";

const { ctx, app, codeOf, purgeAll, grantEditor } = usagesWorld();

const RESTORE = "mutation($ids: [ID!]!) { restoreNodes(ids: $ids) { id } }";
const MOVE =
  "mutation($ids: [ID!]!, $parentId: ID!) { moveNodes(ids: $ids, parentId: $parentId) { id } }";
const COPY =
  "mutation($ids: [ID!]!, $parentId: ID!) { copyNodes(ids: $ids, parentId: $parentId) { id } }";

describe("trashing a used file", () => {
  test("is refused unless forced, and the usage outlives a restore", async () => {
    const shop = await app();
    const file = await shop.file("a.txt");
    await shop.use(file.id);
    const refused = await shop.run(TRASH_FORCE, { ids: [file.id] });
    expect(codeOf(refused)).toBe("files.errors.in-use");
    const forced = await shop.run(TRASH_FORCE, {
      ids: [file.id],
      force: true,
    });
    expect(forced.errors).toBeUndefined();
    expect((await shop.list()).usages).toHaveLength(1);
    await shop.run(RESTORE, { ids: [file.id] });
    const again = await shop.run(TRASH_FORCE, { ids: [file.id] });
    expect(codeOf(again)).toBe("files.errors.in-use");
  });

  test("covers a folder's descendants, and a list is all or nothing", async () => {
    const shop = await app();
    const top = await shop.folder("Top");
    const inner = await shop.folder("Inner", top.id);
    const used = await shop.file("used.txt", inner.id);
    const free = await shop.file("free.txt");
    await shop.use(used.id);
    const refused = await shop.run(TRASH_FORCE, { ids: [free.id, top.id] });
    expect(codeOf(refused)).toBe("files.errors.in-use");
    // Nothing of the list went: the free file is still there to use.
    expect((await shop.use(free.id, "2")).errors).toBeUndefined();
    await shop.drop(free.id, "2");
    await shop.drop(used.id);
    const done = await shop.run(TRASH_FORCE, { ids: [free.id, top.id] });
    expect(done.errors).toBeUndefined();
  });

  test("keeps the usage through a move, and a copy has none", async () => {
    const shop = await app();
    const file = await shop.file("m.txt");
    const folder = await shop.folder("Dest");
    await shop.use(file.id);
    await shop.run(MOVE, { ids: [file.id], parentId: folder.id });
    const copy = await shop.run(COPY, { ids: [file.id], parentId: folder.id });
    const copied = copy.data?.["copyNodes"][0].id as string;
    expect((await shop.list()).usages.map((u) => u.fileId)).toEqual([file.id]);
    const free = await shop.run(TRASH_FORCE, { ids: [copied] });
    expect(free.errors).toBeUndefined();
    const refused = await shop.run(TRASH_FORCE, { ids: [folder.id] });
    expect(codeOf(refused)).toBe("files.errors.in-use");
  });

  test("is forgotten with the file, on a purge", async () => {
    const shop = await app();
    const file = await shop.file("p.txt");
    await shop.use(file.id);
    await shop.run(TRASH_FORCE, { ids: [file.id], force: true });
    expect(await purgeAll(shop.workspace.id)).toMatchObject({
      entries: 1,
    });
    expect((await shop.list()).usages).toEqual([]);
  });

  test("no longer blocks a person once the app is revoked", async () => {
    const shop = await app();
    const folder = await shop.folder("Shared");
    const file = await shop.file("r.txt", folder.id);
    await shop.use(file.id);
    const at = { workspace: shop.workspace.id };
    const editor = await ctx.w.join(shop.workspace, "MEMBER");
    await grantEditor(shop.workspace.id, folder.id, editor.memberId);
    const trash = () =>
      ctx.w.send(editor.user, TRASH_FORCE, {
        ...at,
        variables: { ids: [file.id] },
      });
    expect(codeOf(await trash())).toBe("files.errors.in-use");
    await ctx.w.send(shop.workspace.owner, REVOKE, {
      ...at,
      variables: { id: shop.app.id },
    });
    const seen = await ctx.w.send(editor.user, FILE_USAGES, {
      ...at,
      variables: { id: file.id },
    });
    expect(seen.data?.["node"]).toEqual({ usageCount: 0, usages: [] });
    expect((await trash()).errors).toBeUndefined();
  });
});
