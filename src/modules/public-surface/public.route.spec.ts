import { describe, expect, test } from "bun:test";
import { publicWorld } from "../../../test/public.harness";

const world = publicWorld();

// An app with a READ and an UPLOAD token on its folder.
async function tokens() {
  const app = await world.app();
  const read = await world.token(app);
  const write = await world.token(app, { mode: "UPLOAD" });
  return { app, read, write };
}

describe("POST /public/graphql", () => {
  test("refuses an ad-hoc query and an unknown id as persisted-only", async () => {
    const { read } = await tokens();
    for (const body of [
      { query: "{ widgetSession { mode } }" },
      { id: "widgetSession", query: "{ widgetSession { mode } }" },
      { id: "nope" },
      { id: "toString" },
    ]) {
      const answer = await world.post(read, body);
      expect([answer.status, answer.code]).toEqual([
        400,
        "public.errors.persisted-only",
      ]);
    }
  });

  test("answers the session with the token's folder and no parent", async () => {
    const { app, read } = await tokens();
    const answer = await world.call(read, "widgetSession");
    expect(answer.data?.["widgetSession"]).toMatchObject({
      mode: "READ",
      folder: { id: app.app.rootFolderId, parentId: null },
    });
    expect(answer.headers.get("cache-control")).toBe("no-store");
  });

  test("refuses a request without a token", async () => {
    const answer = await world.call("", "widgetSession");
    expect([answer.status, answer.code]).toEqual([
      401,
      "tokens.errors.invalid",
    ]);
  });

  test("lets an UPLOAD token upload and add, and a READ token do neither", async () => {
    const { read, write } = await tokens();
    const added = await world.add(write, "a.txt", "hello");
    const listed = await world.call(read, "publicNodes");
    expect(listed.data?.["publicNodes"].nodes).toEqual([
      expect.objectContaining({ id: added.id, name: "a.txt", size: 5 }),
    ]);
    expect((await world.upload(read, "x")).status).toBe(403);
    const folder = await world.call(read, "publicCreateFolder", { name: "d" });
    expect(folder.status).toBe(403);
    const file = await world.call(read, "publicAddFile", {
      key: added.key,
      name: "b.txt",
    });
    expect(file.status).toBe(403);
  });

  test("refuses a key another token uploaded, and a key used twice", async () => {
    const { app, write } = await tokens();
    const other = await world.token(app, { mode: "UPLOAD" });
    const key = await world.keyOf(write, "mine");
    const stolen = await world.call(other, "publicAddFile", { key, name: "a" });
    expect(stolen.data).toBeNull();
    const first = await world.call(write, "publicAddFile", { key, name: "a" });
    expect(first.status).toBe(200);
    const again = await world.call(write, "publicAddFile", { key, name: "b" });
    expect(again.data).toBeNull();
  });

  test("pages a folder and gives the path down from the token's folder", async () => {
    const { read, write, app } = await tokens();
    const a = await world.folder(write, "a");
    const b = await world.folder(write, "b", a.id);
    await world.folder(write, "c");
    const first = await world.call(read, "publicFolders", { first: 1 });
    const page = first.data?.["publicFolders"];
    expect(page.pageInfo.hasNextPage).toBe(true);
    const next = await world.call(read, "publicFolders", {
      first: 1,
      after: page.pageInfo.endCursor,
    });
    expect(next.data?.["publicFolders"].nodes[0].name).toBe("c");
    const path = await world.call(read, "publicNodePath", { nodeId: b.id });
    expect(
      path.data?.["publicNodePath"].map((n: { id: string }) => n.id),
    ).toEqual([app.app.rootFolderId, a.id, b.id]);
  });

  test("keeps a token inside its folder on every operation", async () => {
    const { app, write } = await tokens();
    const inside = await world.folder(write, "inside");
    const outside = await world.folder(write, "outside");
    const secret = await world.add(write, "secret.txt", "secret", outside.id);
    const read = await world.token(app, { folderId: inside.id });
    const narrow = await world.token(app, {
      folderId: inside.id,
      mode: "UPLOAD",
    });
    const root = app.app.rootFolderId;
    const key = await world.keyOf(narrow, "escape");
    const attempts: [string, string, Record<string, unknown>][] = [
      [read, "publicNodes", { folderId: outside.id }],
      [read, "publicNodes", { folderId: root }],
      [read, "publicFolders", { folderId: outside.id }],
      [read, "publicNodePath", { nodeId: secret.id }],
      [read, "publicNodePath", { nodeId: root }],
      [read, "publicSearch", { query: "secret", folderId: outside.id }],
      [narrow, "publicCreateFolder", { name: "x", parentId: outside.id }],
      [narrow, "publicAddFile", { key, name: "x", parentId: root }],
    ];
    for (const [token, id, variables] of attempts) {
      const answer = await world.call(token, id, variables);
      expect([id, answer.status >= 400, answer.data]).toEqual([id, true, null]);
    }
    const found = await world.call(read, "publicSearch", { query: "secret" });
    expect(found.data?.["publicSearch"].nodes).toEqual([]);
    expect((await world.read(read, secret.key)).status).toBe(404);
  });

  test("does not let a cursor of the whole folder leak into a narrower one", async () => {
    const { app, read, write } = await tokens();
    const inside = await world.folder(write, "a-inside");
    await world.folder(write, "z-outside");
    const first = await world.call(read, "publicFolders", { first: 1 });
    const after = first.data?.["publicFolders"].pageInfo.endCursor;
    const narrow = await world.token(app, { folderId: inside.id });
    const answer = await world.call(narrow, "publicFolders", { after });
    expect(answer.data?.["publicFolders"]?.nodes ?? []).toEqual([]);
  });

  test("shows only the token's own usage", async () => {
    const { app, write } = await tokens();
    await world.add(write, "a.txt", "12345");
    const own = await world.call(write, "publicStorage");
    expect(own.data?.["publicStorage"]).toMatchObject({
      usedFiles: 1,
      usedBytes: 5,
    });
    const other = await world.token(app);
    const none = await world.call(other, "publicStorage");
    expect(none.data?.["publicStorage"].usedFiles).toBe(0);
  });
});

describe("/public/media", () => {
  test("serves a range of a file of the token's folder", async () => {
    const { read, write } = await tokens();
    const file = await world.add(write, "a.txt", "0123456789");
    const response = await world.read(read, file.key, { range: "bytes=2-4" });
    expect(response.status).toBe(206);
    expect(await response.text()).toBe("234");
    expect(response.headers.get("access-control-expose-headers")).toContain(
      "content-range",
    );
  });

  test("does not let a scoped token in on the other surfaces", async () => {
    const { read, write } = await tokens();
    const file = await world.add(write, "a.txt", "private");
    const headers = { authorization: `Bearer ${read}` };
    for (const path of [
      `/media/files/${file.key}`,
      `/link-media/files/${file.key}`,
    ]) {
      expect((await world.send(path, { headers })).status).toBeGreaterThan(399);
    }
    const graphql = await world.send("/graphql", {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ query: "{ viewer { id } }" }),
    });
    const body = (await graphql.json()) as { errors?: unknown[] };
    expect(body.errors?.length).toBeGreaterThan(0);
  });
});

describe("CORS of /public", () => {
  const preflight = (path: string, origin: string) =>
    world.send(path, {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": "PUT",
        "access-control-request-headers": "authorization,content-type",
      },
    });

  test("answers an allowed origin with that origin and no credentials", async () => {
    await world.app();
    for (const path of ["/public/graphql", "/public/media/files"]) {
      const response = await preflight(path, "https://a.example");
      expect(response.status).toBeLessThan(300);
      expect(response.headers.get("access-control-allow-origin")).toBe(
        "https://a.example",
      );
      expect(response.headers.get("vary")?.toLowerCase()).toContain("origin");
      expect(
        response.headers.get("access-control-allow-credentials"),
      ).toBeNull();
    }
  });

  test("gives a foreign origin no CORS header, preflight or not", async () => {
    const { read } = await tokens();
    const first = await preflight("/public/graphql", "https://evil.example");
    const second = await world.call(
      read,
      "widgetSession",
      undefined,
      "https://evil.example",
    );
    for (const { headers } of [first, second]) {
      expect(headers.get("access-control-allow-origin")).toBeNull();
    }
    expect(second.status).toBeGreaterThan(399);
    expect(second.data).toBeNull();
  });

  test("puts the headers on a refusal, so the page can read its code", async () => {
    await world.app();
    const graphql = await world.post("stxt_unknown", { id: "widgetSession" });
    const media = await world.upload("stxt_unknown", "x");
    for (const { headers } of [graphql, media]) {
      expect(headers.get("access-control-allow-origin")).toBe(
        "https://a.example",
      );
    }
    expect(graphql.code).toBe("tokens.errors.invalid");
    const body = (await media.json()) as {
      errors: { extensions: { code: string } }[];
    };
    expect(body.errors[0]?.extensions.code).toBe("tokens.errors.invalid");
  });
});
