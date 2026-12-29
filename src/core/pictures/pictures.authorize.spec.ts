import { beforeAll, describe, expect, test } from "bun:test";
import { picturesWorld } from "~/pictures.harness";

type World = Awaited<ReturnType<typeof picturesWorld>>;
type User = Awaited<ReturnType<World["h"]["account"]>>;

// The status of `viewer` asking for `subject`'s picture.
async function statusOf(w: World, viewer: User | null, subject: User) {
  return (await w.picture(viewer, subject.principal.accountId)).status;
}

describe("who may see an account's picture", () => {
  let w: World;
  let workspace: Awaited<ReturnType<World["workspaceOf"]>>;
  let member: Awaited<ReturnType<World["join"]>>;
  let outsider: User;
  let support: User;
  let admin: User;

  beforeAll(async () => {
    w = await picturesWorld();
    workspace = await w.workspaceOf(await w.withPicture());
    member = await w.join(workspace, "MEMBER");
    w.givePicture(member.user);
    outsider = await w.withPicture();
    support = await w.operator("viewer");
    admin = await w.operator("admin");
    w.givePicture(support);
    w.givePicture(admin);
  }, 300_000);

  test("oneself", async () => {
    expect(await statusOf(w, outsider, outsider)).toBe(200);
  });

  test("someone of a shared workspace, both ways", async () => {
    expect(await statusOf(w, workspace.owner, member.user)).toBe(200);
    expect(await statusOf(w, member.user, workspace.owner)).toBe(200);
  });

  test("nobody without a shared workspace", async () => {
    expect(await statusOf(w, outsider, member.user)).toBe(404);
    expect(await statusOf(w, member.user, outsider)).toBe(404);
  });

  test("an operator sees another operator", async () => {
    expect(await statusOf(w, support, admin)).toBe(200);
    expect(await statusOf(w, admin, support)).toBe(200);
  });

  test("an operator sees no mere member", async () => {
    expect(await statusOf(w, admin, member.user)).toBe(404);
    expect(await statusOf(w, admin, outsider)).toBe(404);
  });

  test("someone who is no operator sees no operator", async () => {
    expect(await statusOf(w, outsider, admin)).toBe(404);
    expect(await statusOf(w, workspace.owner, support)).toBe(404);
  });

  test("an anonymous request sees nobody", async () => {
    expect(await statusOf(w, null, member.user)).toBe(404);
    expect(await statusOf(w, null, admin)).toBe(404);
  });

  test("a member who left is no longer seen, nor sees", async () => {
    const gone = await w.join(workspace, "MEMBER");
    w.givePicture(gone.user);
    expect(await statusOf(w, member.user, gone.user)).toBe(200);
    const left = await w.send(gone.user, "mutation { leaveWorkspace }", {
      workspace: workspace.id,
    });
    expect(left.errors).toBeUndefined();
    expect(await statusOf(w, member.user, gone.user)).toBe(404);
    expect(await statusOf(w, gone.user, member.user)).toBe(404);
  });

  test("an archived workspace shares nothing", async () => {
    const other = await w.workspaceOf(await w.withPicture());
    const peer = await w.join(other, "MEMBER");
    expect(await statusOf(w, peer.user, other.owner)).toBe(200);
    await w.archive(other);
    expect(await statusOf(w, peer.user, other.owner)).toBe(404);
  });
});

describe("a client app", () => {
  test("sees no picture, bound to the workspace or not", async () => {
    const w = await picturesWorld({
      client: async (request) =>
        request.headers.has("x-spec-client")
          ? ({ kind: "client", clientId: "spec-client" } as const)
          : null,
    });
    const workspace = await w.workspaceOf(await w.withPicture());
    const path = `/media/accounts/${workspace.owner.principal.accountId}/picture`;
    const headers = {
      "x-spec-client": "1",
      "x-storix-workspace": workspace.id,
    };

    // Refused by the client guard, whatever the route.
    expect((await w.get(path, headers)).status).toBe(403);

    const bound = await w.send(
      workspace.owner,
      `mutation($input: CreateClientAppInput!) {
        createClientApp(input: $input) { id }
      }`,
      {
        workspace: workspace.id,
        variables: {
          input: {
            clientId: "spec-client",
            name: "Shop",
            scopes: ["FILES_READ"],
          },
        },
      },
    );
    expect(bound.errors).toBeUndefined();
    // A bound client passes the guard and is still no viewer.
    const res = await w.get(path, headers);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  }, 300_000);
});
