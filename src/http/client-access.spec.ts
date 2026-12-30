import { describe, expect, test } from "bun:test";
import { CHANGE, clientsWorld, REVOKE } from "../../test/client-apps.harness";
import { CREATE, ROOTS } from "../../test/nodes.harness";
import { WORKSPACE_HEADER } from "../../test/workspaces.harness";
import { API } from "../config/clavix.harness";
import { fakeClavix } from "../core/identity/identity.clavix.harness";
import { clientHeader } from "./csrf";

const { ctx, bound, ask, machine, addFile, call, codeOf, provider } =
  clientsWorld();

const NODE_QUERY =
  "query($id: ID!) { node(id: $id) { id name ownerId myRole } }";
const ADD = `mutation($input: AddFileInput!) { addFile(input: $input) { id key ownerId ancestors } }`;

async function scene(input: { scopes?: string[] } = {}) {
  const { workspace, app } = await bound(input);
  const at = { workspace: workspace.id };
  const roots = await ctx.w.send(workspace.owner, ROOTS, at);
  const mine = roots.data?.["roots"][0].id as string;
  const outside = await addFile(
    workspace.owner,
    workspace.id,
    mine,
    "private.txt",
  );
  const run = (query: string, variables?: Record<string, unknown>) =>
    ask(app.clientId, workspace.id, query, variables);
  const put = async (body = "hello") => {
    const res = await machine(app.clientId, workspace.id, "/media/files", {
      method: "PUT",
      body,
      headers: {
        "content-type": "text/plain",
        "content-length": String(body.length),
      },
    });
    return res;
  };
  const get = (key: string) =>
    machine(app.clientId, workspace.id, `/media/files/${key}`);
  return { workspace, app, at, mine, outside, run, put, get };
}

describe("a machine client in its app space", () => {
  test("stores, reads and lists what is under its folder", async () => {
    const s = await scene();
    const folder = await s.run(CREATE, {
      parentId: s.app.rootFolderId,
      name: "Orders",
    });
    expect(folder.errors).toBeUndefined();
    const up = await s.put("invoice");
    expect(up.status).toBe(200);
    const { key } = (await up.json()) as { key: string };
    const added = await s.run(ADD, {
      input: {
        key,
        name: "a.txt",
        parentId: folder.data?.["createFolder"].id,
      },
    });
    expect(added.data?.["addFile"].ownerId).toBe(`client:${s.app.id}`);
    const got = await s.get(key);
    expect(got.status).toBe(200);
    expect(await got.text()).toBe("invoice");
    const roots = await s.run(ROOTS);
    expect(roots.data?.["roots"].map((n: { id: string }) => n.id)).toEqual([
      s.app.rootFolderId,
    ]);
  });

  test("finds nothing outside it: the answer is that of a missing node", async () => {
    const s = await scene();
    const missing = "0123456789abcdef01234567";
    for (const id of [s.outside.id, s.outside.parentId as string]) {
      const real = await s.run(NODE_QUERY, { id });
      const gone = await s.run(NODE_QUERY, { id: missing });
      expect(codeOf(real)).toBe("nodes.errors.not-found");
      expect(codeOf(gone)).toBe("nodes.errors.not-found");
    }
    for (const [query, variables] of [
      [CREATE, { parentId: s.mine, name: "x" }],
      [
        "mutation($ids: [ID!]!) { trashNodes(ids: $ids) { id } }",
        { ids: [s.outside.id] },
      ],
      [
        "mutation($ids: [ID!]!, $parentId: ID!) { moveNodes(ids: $ids, parentId: $parentId) { id } }",
        { ids: [s.outside.id], parentId: s.app.rootFolderId },
      ],
      [
        "mutation($ids: [ID!]!, $parentId: ID!) { copyNodes(ids: $ids, parentId: $parentId) { id } }",
        { ids: [s.outside.id], parentId: s.app.rootFolderId },
      ],
      [
        "mutation($input: CreateShareLinkInput!) { createShareLink(input: $input) { token } }",
        { input: { nodeId: s.outside.id } },
      ],
    ] as const) {
      const result = await s.run(query, variables);
      expect(result.errors).toBeDefined();
      expect(JSON.stringify(result.errors)).toContain("not-found");
    }
    const read = await s.get(s.outside.key);
    const none = await s.get(`${s.outside.key}x`);
    expect(read.status).toBeGreaterThanOrEqual(400);
    expect(read.status).toBe(none.status);
  });

  test("cannot put another's object under its folder", async () => {
    const s = await scene();
    const added = await s.run(ADD, {
      input: {
        key: s.outside.key,
        name: "stolen.txt",
        parentId: s.app.rootFolderId,
      },
    });
    expect(added.errors).toBeDefined();
  });

  test("does not reach another client's space", async () => {
    const s = await scene();
    const other = await scene();
    const result = await s.run(NODE_QUERY, { id: other.app.rootFolderId });
    expect(codeOf(result)).toBe("nodes.errors.not-found");
    const elsewhere = await ask(
      s.app.clientId,
      other.workspace.id,
      NODE_QUERY,
      { id: other.app.rootFolderId },
    );
    expect(codeOf(elsewhere)).toBe("client-apps.errors.not-bound");
  });

  test("does only what its scopes allow", async () => {
    const s = await scene({ scopes: ["FILES_READ"] });
    expect((await s.run(ROOTS)).errors).toBeUndefined();
    const write = await s.run(CREATE, {
      parentId: s.app.rootFolderId,
      name: "no",
    });
    expect(codeOf(write)).toBe("client-apps.errors.forbidden");
    const link = await s.run("{ shareLinks { pageInfo { hasNextPage } } }");
    expect(codeOf(link)).toBe("client-apps.errors.forbidden");
    expect((await s.put()).status).toBe(403);
  });

  test("shares what is in its space, with SHARES_WRITE", async () => {
    const s = await scene();
    const made = await s.run(
      "mutation($input: CreateShareLinkInput!) { createShareLink(input: $input) { token link { id createdBy } } }",
      { input: { nodeId: s.app.rootFolderId } },
    );
    expect(made.errors).toBeUndefined();
    const listed = await s.run("{ shareLinks { links { id } } }");
    expect(listed.data?.["shareLinks"].links).toHaveLength(1);
  });
});

describe("a machine request is refused", () => {
  const PROBE = "{ roots { id } }";

  test("on its very next request once disabled, and once revoked", async () => {
    const s = await scene();
    expect((await s.run(PROBE)).errors).toBeUndefined();
    const change = await ctx.w.send(s.workspace.owner, CHANGE, {
      ...s.at,
      variables: {
        id: s.app.id,
        input: { version: s.app.version, enabled: false },
      },
    });
    expect(change.errors).toBeUndefined();
    const disabled = await s.run(PROBE);
    expect(codeOf(disabled)).toBe("client-apps.errors.not-bound");
    expect(disabled.response.status).toBe(403);
    expect((await s.put()).status).toBe(403);
    await ctx.w.send(s.workspace.owner, REVOKE, {
      ...s.at,
      variables: { id: s.app.id },
    });
    expect(codeOf(await s.run(PROBE))).toBe("client-apps.errors.not-bound");
  });

  test("the same way for no binding, no workspace and an unknown one", async () => {
    const s = await scene();
    for (const [client, workspace] of [
      ["stranger", s.workspace.id],
      [s.app.clientId, undefined],
      [s.app.clientId, "0123456789abcdef01234567"],
    ] as const) {
      const result = await ask(client, workspace, PROBE);
      expect(codeOf(result)).toBe("client-apps.errors.not-bound");
      expect(result.response.status).toBe(403);
    }
  });

  test("without the integration scope, and with the person scope alone", async () => {
    const s = await scene();
    for (const scope of ["openid", "storix:api"]) {
      const result = await ask(
        s.app.clientId,
        s.workspace.id,
        PROBE,
        undefined,
        { scope },
      );
      expect(result.errors).toBeDefined();
      expect([401, 403]).toContain(result.response.status);
    }
  });

  test("with a bearer token: a machine token must be DPoP-bound", async () => {
    const s = await scene();
    const signed = await provider.current.signedIn(`${API}/graphql`, "POST", {
      sub: s.app.clientId,
      client_id: s.app.clientId,
      scope: "storix:integration",
    });
    const bearer = `Bearer ${signed["authorization"]?.slice("DPoP ".length)}`;
    const response = await ctx.w.h.app.fetch(
      new Request(`${API}/graphql`, {
        method: "POST",
        headers: {
          authorization: bearer,
          "content-type": "application/json",
          [clientHeader]: "spec",
          [WORKSPACE_HEADER]: s.workspace.id,
        },
        body: JSON.stringify({ query: PROBE }),
      }),
    );
    expect(response.status).toBe(401);
  });

  test("503 when the provider cannot be reached", async () => {
    const s = await scene();
    const usual = provider.current;
    // A provider whose key set was never read, and is gone.
    const gone = await fakeClavix();
    provider.current = gone;
    await gone.stop();
    const result = await ask(s.app.clientId, s.workspace.id, PROBE);
    provider.current = usual;
    expect(result.response.status).toBe(503);
  });
});

describe("what a person does is unchanged", () => {
  test("a member sees no app space among their roots and cannot write in it", async () => {
    const s = await scene();
    const { user } = await ctx.w.join(s.workspace, "MEMBER");
    const seen = await ctx.w.send(user, NODE_QUERY, {
      ...s.at,
      variables: { id: s.app.rootFolderId },
    });
    expect(codeOf(seen)).toBe("nodes.errors.not-found");
    const write = await ctx.w.send(s.workspace.owner, CREATE, {
      ...s.at,
      variables: { parentId: s.app.rootFolderId, name: "x" },
    });
    expect(write.errors).toBeDefined();
    const res = await call(s.workspace.owner, s.workspace.id, "/media/files/x");
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});
