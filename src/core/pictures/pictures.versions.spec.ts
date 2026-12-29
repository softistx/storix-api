import { beforeAll, describe, expect, test } from "bun:test";
import { pictureVersionOf } from "@/core/identity";
import { picturesWorld, pictureUrlOf } from "~/pictures.harness";
import { specSubject } from "../identity/identity.harness";

type World = Awaited<ReturnType<typeof picturesWorld>>;
type User = Awaited<ReturnType<World["h"]["account"]>>;

const versionFor = (user: User) =>
  pictureVersionOf(pictureUrlOf(specSubject(user.principal.accountId)));

describe("pictureVersion", () => {
  let w: World;
  let workspace: Awaited<ReturnType<World["workspaceOf"]>>;
  let bare: Awaited<ReturnType<World["join"]>>;

  beforeAll(async () => {
    w = await picturesWorld();
    workspace = await w.workspaceOf(await w.withPicture());
    bare = await w.join(workspace, "MEMBER");
  }, 300_000);

  test("Viewer", async () => {
    const q = "{ viewer { pictureVersion } }";
    const mine = await w.send(workspace.owner, q);
    expect(mine.data?.["viewer"].pictureVersion).toBe(
      versionFor(workspace.owner),
    );
    const none = await w.send(bare.user, q);
    expect(none.data?.["viewer"].pictureVersion).toBeNull();
  });

  test("Member, one read a person", async () => {
    w.provider.reads.length = 0;
    const result = await w.send(
      workspace.owner,
      "{ members(first: 100) { nodes { accountId pictureVersion } } }",
      { workspace: workspace.id },
    );
    expect(result.errors).toBeUndefined();
    const byAccount = new Map(
      result.data?.["members"].nodes.map(
        (node: { accountId: string; pictureVersion: string | null }) => [
          node.accountId,
          node.pictureVersion,
        ],
      ),
    );
    expect(byAccount.get(workspace.owner.principal.accountId)).toBe(
      versionFor(workspace.owner),
    );
    expect(byAccount.get(bare.user.principal.accountId)).toBeNull();
    expect(w.provider.reads).toHaveLength(2);
  });

  test("NodeOwner and the audit log's member actor", async () => {
    const at = { workspace: workspace.id };
    const roots = await w.send(
      workspace.owner,
      "{ roots { owner { pictureVersion } } }",
      at,
    );
    expect(roots.errors).toBeUndefined();
    expect(roots.data?.["roots"][0].owner.pictureVersion).toBe(
      versionFor(workspace.owner),
    );
    const log = await w.send(
      workspace.owner,
      "{ auditEvents(first: 100) { nodes { actor { type id pictureVersion } } } }",
      at,
    );
    expect(log.errors).toBeUndefined();
    const actors = log.data?.["auditEvents"].nodes.map(
      (node: { actor: { id: string; pictureVersion: string | null } }) =>
        node.actor,
    );
    expect(actors.length).toBeGreaterThan(0);
    expect(actors).toContainEqual({
      type: "MEMBER",
      id: workspace.owner.principal.accountId,
      pictureVersion: versionFor(workspace.owner),
    });
  });

  test("Operator, with the account the picture is asked by", async () => {
    const admin = await w.operator("admin");
    const support = await w.operator("viewer");
    w.givePicture(admin);
    const result = await w.send(
      admin,
      "{ operators { email accountId pictureVersion } }",
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.["operators"]).toContainEqual({
      email: admin.email,
      accountId: admin.principal.accountId,
      pictureVersion: versionFor(admin),
    });
    expect(result.data?.["operators"]).toContainEqual({
      email: support.email,
      accountId: support.principal.accountId,
      pictureVersion: null,
    });
  });

  test("a provider that is down gives null, not an error", async () => {
    w.provider.down = true;
    const result = await w.send(
      workspace.owner,
      "{ viewer { name pictureVersion } }",
    );
    w.provider.down = false;
    expect(result.errors).toBeUndefined();
    expect(result.data?.["viewer"].pictureVersion).toBeNull();
  });
});
