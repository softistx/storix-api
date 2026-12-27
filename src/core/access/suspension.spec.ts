import { describe, expect, test } from "bun:test";
import { clientsWorld } from "../../../test/client-apps.harness";
import { CREATE, ROOTS } from "../../../test/nodes.harness";
import { setSuspended } from "../../../test/suspension";
import { WORKSPACE_HEADER } from "../../../test/workspaces.harness";
import { ACCEPT, ISSUE } from "../invitations/invitations.flow.harness";

const world = clientsWorld();
const SUSPENDED = "workspaces.errors.suspended";
const TEAM = `mutation { createTeam(name: "Ops") { id } }`;

async function suspended() {
  const { workspace, app } = await world.bound();
  await setSuspended(workspace.id, true);
  return { workspace, app, at: { workspace: workspace.id } };
}

const upload = (
  path: "files" | "avatars",
  workspaceId: string,
  headers: Record<string, string>,
) =>
  world.ctx.w.h.app.fetch(
    new Request(`http://localhost/media/${path}`, {
      method: "PUT",
      body: "hello",
      headers: {
        ...headers,
        [WORKSPACE_HEADER]: workspaceId,
        "content-type": path === "files" ? "text/plain" : "image/png",
      },
    }),
  );

const refusalOf = async (response: Response) => {
  const body = (await response.json()) as {
    errors?: { extensions?: { code?: string } }[];
  };
  return [response.status, body.errors?.[0]?.extensions?.code];
};

describe("a suspended workspace", () => {
  test("reads pass and writes are refused until it is restored", async () => {
    const { workspace, app, at } = await suspended();
    const { send, codeOf } = world.ctx.w;
    const read = await send(workspace.owner, ROOTS, at);
    expect(read.errors).toBeUndefined();

    expect(codeOf(await send(workspace.owner, TEAM, at))).toBe(SUSPENDED);
    const folder = {
      ...at,
      variables: { parentId: app.rootFolderId, name: "a" },
    };
    expect(codeOf(await send(workspace.owner, CREATE, folder))).toBe(SUSPENDED);

    await setSuspended(workspace.id, false);
    expect((await send(workspace.owner, TEAM, at)).errors).toBeUndefined();
  });

  test("keeps the other refusals first", async () => {
    const { workspace, at } = await suspended();
    const { send, codeOf, join, h } = world.ctx.w;
    const stranger = await h.account();
    expect(codeOf(await send(null, TEAM, at))).toBe(
      "auth.errors.unauthenticated",
    );
    expect(codeOf(await send(stranger, TEAM, at))).toBe(
      "workspaces.errors.not-found",
    );
    const { user } = await join(workspace, "MEMBER");
    expect(codeOf(await send(user, TEAM, at))).toBe("auth.errors.forbidden");
  });

  test("leaves the account's own mutations open", async () => {
    const { workspace, at } = await suspended();
    const result = await world.ctx.w.send(
      workspace.owner,
      "mutation { markNoticesRead }",
      at,
    );
    expect(result.errors).toBeUndefined();
  });

  test("refuses a client app's write and lets it read", async () => {
    const { workspace, app } = await suspended();
    const read = await world.ask(app.clientId, workspace.id, ROOTS);
    expect(read.errors).toBeUndefined();
    const write = await world.ask(app.clientId, workspace.id, CREATE, {
      parentId: app.rootFolderId,
      name: "a",
    });
    expect(world.codeOf(write)).toBe(SUSPENDED);
  });

  test("refuses uploads of files and avatars", async () => {
    const { workspace } = await suspended();
    for (const path of ["files", "avatars"] as const) {
      const answer = await upload(path, workspace.id, workspace.owner.headers);
      expect(await refusalOf(answer)).toEqual([403, SUSPENDED]);
    }
    await setSuspended(workspace.id, false);
    const open = await upload("files", workspace.id, workspace.owner.headers);
    expect(open.status).toBe(200);
  });

  test("takes no invitee until it is restored", async () => {
    const workspace = await world.ctx.w.workspaceOf();
    const { send, codeOf, h } = world.ctx.w;
    const guest = await h.account();
    const issued = await send(workspace.owner, ISSUE, {
      workspace: workspace.id,
      variables: { scope: workspace.id, email: guest.email, role: "MEMBER" },
    });
    expect(issued.errors).toBeUndefined();
    await h.identity.settled();
    const code = h.invitationCodeFor(guest.email);
    await setSuspended(workspace.id, true);
    const accept = () => send(guest, ACCEPT, { variables: { code } });
    expect(codeOf(await accept())).toBe(SUSPENDED);
    await setSuspended(workspace.id, false);
    expect((await accept()).errors).toBeUndefined();
  });
});
