import { describe, expect, test } from "bun:test";
import { FILE_USAGES, usagesWorld } from "../../../../test/usages.harness";

const { ctx, app, codeOf } = usagesWorld();

const PAGE = `query($parentId: ID!) { nodes(parentId: $parentId) { nodes { id ... on File { usageCount usages { refId } } } } }`;

describe("File.usages and File.usageCount", () => {
  test("answer every file of a page, for the app and for a person", async () => {
    const shop = await app();
    const one = await shop.file("1.txt");
    const two = await shop.file("2.txt");
    await shop.use(one.id, "1");
    await shop.use(one.id, "2");
    const variables = { parentId: shop.app.rootFolderId };
    const expected = [
      { id: one.id, usageCount: 2, usages: [{ refId: "2" }, { refId: "1" }] },
      { id: two.id, usageCount: 0, usages: [] },
    ];
    const mine = await shop.run(PAGE, variables);
    expect(mine.data?.["nodes"].nodes).toEqual(expected);
    const owner = await ctx.w.send(shop.workspace.owner, PAGE, {
      workspace: shop.workspace.id,
      variables,
    });
    expect(owner.data?.["nodes"].nodes).toEqual(expected);
  });

  test("count more rows than they list", async () => {
    const shop = await app();
    const file = await shop.file("many.txt");
    for (let i = 0; i < 101; i++) await shop.use(file.id, String(i));
    const found = await shop.run(FILE_USAGES, { id: file.id });
    expect(found.data?.["node"].usageCount).toBe(101);
    expect(found.data?.["node"].usages).toHaveLength(100);
    expect(found.data?.["node"].usages[0]).toEqual({
      app: "Shop",
      refId: "100",
    });
  }, 60_000);

  test("need usages:write from a client app", async () => {
    const reader = await app({ scopes: ["FILES_READ", "FILES_WRITE"] });
    const file = await reader.file("x.txt");
    const found = await reader.run(FILE_USAGES, { id: file.id });
    expect(codeOf(found)).toBe("client-apps.errors.forbidden");
  });
});
