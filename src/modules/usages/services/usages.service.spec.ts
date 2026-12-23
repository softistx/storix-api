import { describe, expect, test } from "bun:test";
import { REMOVE, SET, usagesWorld } from "../../../../test/usages.harness";

const { ctx, app, another, codeOf } = usagesWorld();

const AUDIT = `{ auditEvents(first: 100) { nodes { action target { id } } } }`;

describe("recording where a file is used", () => {
  test("is one record per file and reference, however often it is set", async () => {
    const shop = await app();
    const file = await shop.file("a.txt");
    const first = await shop.use(file.id, "1", {
      url: "https://shop.example/p/1",
    });
    expect(first.data?.["setFileUsage"]).toMatchObject({
      fileId: file.id,
      appId: shop.app.id,
      app: "Shop",
      refType: "product",
      refId: "1",
      label: "Product 1",
      url: "https://shop.example/p/1",
    });
    const again = await shop.use(file.id, "1", {
      url: "https://shop.example/p/1",
    });
    expect(again.data?.["setFileUsage"]).toEqual(first.data?.["setFileUsage"]);
    const renamed = await shop.use(file.id, "1", { label: "Chair" });
    expect(renamed.data?.["setFileUsage"]).toMatchObject({
      id: first.data?.["setFileUsage"].id,
      label: "Chair",
      url: null,
    });
    await shop.use(file.id, "2");
    expect((await shop.list()).usages.map((u) => u.refId)).toEqual(["2", "1"]);
  });

  test("is undone once, and audited only when something changed", async () => {
    const shop = await app();
    const file = await shop.file("b.txt");
    await shop.use(file.id);
    await shop.use(file.id);
    expect((await shop.drop(file.id)).data?.["removeFileUsage"]).toBe(true);
    expect((await shop.drop(file.id)).data?.["removeFileUsage"]).toBe(false);
    const audit = await ctx.w.send(shop.workspace.owner, AUDIT, {
      workspace: shop.workspace.id,
    });
    const actions = audit.data?.["auditEvents"].nodes
      .filter((e: { target?: { id: string } }) => e.target?.id === file.id)
      .map((e: { action: string }) => e.action)
      .filter((action: string) => action.startsWith("file.usage."));
    expect(actions).toEqual(["file.usage.remove", "file.usage.set"]);
  });

  test("refuses another app's file, and keeps the rows apart", async () => {
    const shop = await app();
    const blog = await another(shop.workspace);
    const file = await shop.file("c.txt");
    await shop.use(file.id);
    expect(codeOf(await blog.use(file.id))).toBe("nodes.errors.not-found");
    expect(codeOf(await blog.drop(file.id))).toBe("nodes.errors.not-found");
    expect((await blog.list()).usages).toEqual([]);
    expect((await shop.list()).usages).toHaveLength(1);
  });

  test("stays in its own workspace", async () => {
    const shop = await app();
    const elsewhere = await app();
    const file = await shop.file("w.txt");
    await shop.use(file.id);
    expect(codeOf(await elsewhere.use(file.id))).toBe("nodes.errors.not-found");
    expect((await elsewhere.list()).usages).toEqual([]);
    expect((await elsewhere.list({ fileId: file.id })).usages).toEqual([]);
    expect((await shop.list()).usages).toHaveLength(1);
  });

  test("is for client apps with usages:write, not for people", async () => {
    const shop = await app();
    const file = await shop.file("d.txt");
    const at = { workspace: shop.workspace.id };
    const input = { fileId: file.id, refType: "product", refId: "1" };
    for (const [query, variables] of [
      [SET, { input: { ...input, label: "x" } }],
      [REMOVE, { input }],
    ] as const) {
      const result = await ctx.w.send(shop.workspace.owner, query, {
        ...at,
        variables,
      });
      expect(codeOf(result)).toBe("auth.errors.forbidden");
    }
    const reader = await app({ scopes: ["FILES_READ", "FILES_WRITE"] });
    const own = await reader.file("e.txt");
    expect(codeOf(await reader.use(own.id))).toBe(
      "client-apps.errors.forbidden",
    );
  });

  test("refuses a folder, a trashed file and a bad input", async () => {
    const shop = await app();
    const folder = await shop.folder("F");
    expect(codeOf(await shop.use(folder.id))).toBe("files.errors.not-a-file");
    const file = await shop.file("f.txt");
    for (const more of [{ url: "ftp://x" }, { label: "" }, { refType: "" }]) {
      expect(codeOf(await shop.use(file.id, "1", more))).toBe(
        "validation.errors.invalid-input",
      );
    }
    await shop.run("mutation($ids: [ID!]!) { trashNodes(ids: $ids) { id } }", {
      ids: [file.id],
    });
    expect(codeOf(await shop.use(file.id))).toBe("nodes.errors.not-found");
  });

  test("stays inside its workspace", async () => {
    const one = await app();
    const two = await app();
    const file = await one.file("g.txt");
    await one.use(file.id);
    expect(codeOf(await two.use(file.id))).toBe("nodes.errors.not-found");
    expect((await two.list()).usages).toEqual([]);
  });
});
