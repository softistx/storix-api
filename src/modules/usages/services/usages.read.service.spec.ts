import { describe, expect, test } from "bun:test";
import { CHANGE, REVOKE } from "../../../../test/client-apps.harness";
import { USAGES, usagesWorld } from "../../../../test/usages.harness";

const { ctx, app, codeOf } = usagesWorld();

async function scene() {
  const shop = await app();
  const file = await shop.file("a.txt");
  const other = await shop.file("b.txt");
  await shop.use(file.id, "1");
  await shop.use(file.id, "2");
  await shop.use(other.id, "1");
  const at = { workspace: shop.workspace.id };
  const asOwner = (variables: Record<string, unknown>) =>
    ctx.w.send(shop.workspace.owner, USAGES, { ...at, variables });
  const appsSeen = async () => {
    const result = await asOwner({ fileId: file.id });
    return result.data?.["usages"].usages.map((u: { app: string }) => u.app);
  };
  return { shop, file, other, at, asOwner, appsSeen };
}

describe("listing usages", () => {
  test("pages and filters a client's own rows", async () => {
    const { shop, file, other } = await scene();
    const one = await shop.list({ first: 2 });
    expect(one.pageInfo.hasNextPage).toBe(true);
    const two = await shop.list({ first: 2, after: one.pageInfo.endCursor });
    expect(two.pageInfo.hasNextPage).toBe(false);
    expect([...one.usages, ...two.usages].map((u) => u.fileId)).toEqual([
      other.id,
      file.id,
      file.id,
    ]);
    expect((await shop.list({ fileId: file.id })).usages).toHaveLength(2);
    expect((await shop.list({ refId: "1" })).usages).toHaveLength(2);
    expect((await shop.list({ refType: "page" })).usages).toEqual([]);
    expect((await shop.list({ fileId: "nope" })).usages).toEqual([]);
    const wrong = await shop.run(USAGES, {
      refId: "1",
      after: one.pageInfo.endCursor,
    });
    expect(codeOf(wrong)).toBe("validation.errors.invalid-cursor");
  });

  test("asks a person for a file they can read", async () => {
    const { shop, file, at, asOwner } = await scene();
    expect(codeOf(await asOwner({}))).toBe("validation.errors.invalid-input");
    const { user } = await ctx.w.join(shop.workspace, "MEMBER");
    const hidden = await ctx.w.send(user, USAGES, {
      ...at,
      variables: { fileId: file.id },
    });
    expect(codeOf(hidden)).toBe("nodes.errors.not-found");
  });

  test("shows a person every app that is not revoked", async () => {
    const { shop, at, appsSeen } = await scene();
    expect(await appsSeen()).toEqual(["Shop", "Shop"]);
    const disable = await ctx.w.send(shop.workspace.owner, CHANGE, {
      ...at,
      variables: {
        id: shop.app.id,
        input: { version: shop.app.version, enabled: false },
      },
    });
    expect(disable.errors).toBeUndefined();
    expect(await appsSeen()).toEqual(["Shop", "Shop"]);
    await ctx.w.send(shop.workspace.owner, REVOKE, {
      ...at,
      variables: { id: shop.app.id },
    });
    expect(await appsSeen()).toEqual([]);
  });
});
