import { describe, expect, test } from "bun:test";
import {
  LINK_NODES,
  OPEN_LINK,
  SHARE_LINK,
  visitorWorld,
} from "../../../../test/links.visitor.harness";

const t = visitorWorld();
const PASSWORD = "correct horse battery";

describe("a share link's visitor", () => {
  test("learns only that a password is needed until it is passed", async () => {
    const a = await t.area();
    const { token, link } = await a.create(a.owner, { password: PASSWORD });

    const before = await t.raw(SHARE_LINK, { token });

    expect(JSON.parse(before.body).data.shareLink).toEqual({
      passwordRequired: true,
      retryAfter: null,
      node: null,
    });
    for (const secret of [link.id, a.folder.id, a.workspace.id, "Plans"]) {
      expect(before.body).not.toContain(secret);
    }
    const grant = await t.open(token, PASSWORD);
    const after = await t.ask(SHARE_LINK, { token }, grant);
    expect(after.data?.["shareLink"]).toMatchObject({
      node: { id: a.folder.id, name: "Plans", type: "FOLDER" },
    });
  });

  test("browses the linked folder and reads its files", async () => {
    const a = await t.area();
    const sub = await a.owner.folder(a.folder.id, "Sub");
    const file = await t.file(a, sub.id, "a.txt");
    const { token } = await a.create(a.owner);
    const grant = await t.open(token);

    const top = await t.ask(LINK_NODES, { token }, grant);
    const inside = await t.ask(LINK_NODES, { token, parentId: sub.id }, grant);
    const read = await t.media(file.key, grant, {
      headers: { range: "bytes=2-5" },
    });

    expect(top.data?.["linkNodes"]).toMatchObject({
      nodes: [{ id: sub.id, name: "Sub" }],
    });
    expect(inside.data?.["linkNodes"]).toMatchObject({
      nodes: [{ id: file.id, key: file.key }],
    });
    expect(read.status).toBe(206);
    expect(await read.text()).toBe("2345");
    expect(read.headers.get("cache-control")).toBe("no-store");
    expect(read.headers.get("x-robots-tag")).toBe("noindex");
    expect(read.headers.get("referrer-policy")).toBe("no-referrer");
  });

  test("is refused a node outside the linked subtree, over GraphQL and media", async () => {
    const a = await t.area();
    const other = await a.owner.folder(a.root.id, "Private");
    const secret = await t.file(a, other.id, "secret.txt");
    const { token } = await a.create(a.owner);
    const grant = await t.open(token);

    for (const parentId of [other.id, a.root.id]) {
      const listed = await t.ask(LINK_NODES, { token, parentId }, grant);
      expect(a.w.codeOf(listed)).toBe("links.errors.not-found");
    }
    const read = await t.media(secret.key, grant);
    expect(read.status).toBe(404);
    expect(await read.text()).toContain("links.errors.not-found");
  });

  test("is refused without a grant, and by the grant of another link", async () => {
    const a = await t.area();
    const file = await t.file(a, a.folder.id, "a.txt");
    const one = await a.create(a.owner);
    const two = await a.create(a.owner);
    const grant = await t.open(two.token);

    expect((await t.media(file.key)).status).toBe(404);
    expect((await t.media(file.key, "not-a-grant")).status).toBe(404);
    const listed = await t.ask(LINK_NODES, { token: one.token }, grant);
    expect(a.w.codeOf(listed)).toBe("links.errors.not-found");
  });

  test("gets one byte-identical 404 for every link that cannot be opened", async () => {
    const a = await t.area();
    const REVOKE = "mutation($id: ID!) { revokeShareLink(id: $id) { id } }";
    const TRASH = "mutation($ids: [ID!]!) { trashNodes(ids: $ids) { id } }";

    const revoked = await a.create(a.owner);
    await a.owner.send(REVOKE, { id: revoked.link.id });
    const expired = await a.create(a.owner);
    await a.expire(expired.link.id);
    const spent = await a.create(a.owner, { maxDownloads: 1 });
    await a.spend(spent.link.id);

    const outer = await a.owner.folder(a.root.id, "Outer");
    const inner = await a.owner.folder(outer.id, "Inner");
    const binned = await a.create(a.owner, { nodeId: outer.id });
    const below = await a.create(a.owner, { nodeId: inner.id });
    await a.owner.send(TRASH, { ids: [outer.id] });

    const editor = await a.grantee("EDITOR");
    const orphaned = await a.create(editor);
    await a.reshare(editor.memberId, "VIEWER");

    const unknown = "A".repeat(revoked.token.length);
    const tokens = [
      unknown,
      revoked.token,
      expired.token,
      spent.token,
      binned.token,
      below.token,
      orphaned.token,
    ];
    for (const [query, variables] of [
      [SHARE_LINK, {}],
      [OPEN_LINK, { password: PASSWORD }],
    ] as const) {
      const answers = await Promise.all(
        tokens.map((token) => t.raw(query, { token, ...variables })),
      );
      expect(answers[0]?.body).toContain("links.errors.not-found");
      for (const answer of answers) expect(answer).toEqual(answers[0] as never);
    }
  });

  test("loses a grant when the link stops being openable", async () => {
    const a = await t.area();
    const file = await t.file(a, a.folder.id, "a.txt");
    const editor = await a.grantee("EDITOR");
    const { token } = await a.create(editor);
    const grant = await t.open(token);
    expect((await t.media(file.key, grant)).status).toBe(200);

    await a.reshare(editor.memberId, "VIEWER");

    expect((await t.media(file.key, grant)).status).toBe(404);
    const listed = await t.ask(LINK_NODES, { token }, grant);
    expect(a.w.codeOf(listed)).toBe("links.errors.not-found");
  });
});
