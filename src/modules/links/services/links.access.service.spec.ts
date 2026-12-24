import { describe, expect, test } from "bun:test";
import {
  CREATE_LINK,
  codeOf,
  LIST_LINKS,
  linksArea,
  NODE_LINKS,
  REISSUE_LINK,
  REVOKE_LINK,
  UPDATE_LINK,
} from "../../../../test/links.harness";

describe("who manages a share link", () => {
  test("a viewer cannot create, change or revoke one, and sees none on the node", async () => {
    const area = await linksArea();
    const { link } = await area.create(area.owner);
    const viewer = await area.grantee("VIEWER");
    const input = { nodeId: area.folder.id };
    for (const [query, variables] of [
      [CREATE_LINK, { input }],
      [UPDATE_LINK, { id: link.id, input: { label: "x" } }],
      [REISSUE_LINK, { id: link.id }],
      [REVOKE_LINK, { id: link.id }],
    ] as const) {
      const result = await viewer.send(query, variables);
      expect(codeOf(result)).toBe("shares.errors.owner-only");
    }
    const seen = await viewer.send(NODE_LINKS, { id: area.folder.id });
    expect(seen.data?.["node"]).toEqual({ links: [] });
    const listed = await viewer.send(LIST_LINKS);
    expect(listed.data?.["shareLinks"].links).toEqual([]);
  });

  test("an editor makes and revokes links; the node's owner sees them", async () => {
    const area = await linksArea();
    const editor = await area.grantee("EDITOR");
    const { link } = await area.create(editor);
    const seen = await area.owner.send(NODE_LINKS, { id: area.folder.id });
    expect(seen.data?.["node"]).toEqual({
      links: [{ id: link.id, status: "ACTIVE" }],
    });
    const listed = await area.owner.send(LIST_LINKS);
    expect(listed.data?.["shareLinks"].links).toMatchObject([
      { id: link.id, nodeName: "Plans" },
    ]);
    const revoked = await editor.send(REVOKE_LINK, { id: link.id });
    expect(revoked.data?.["revokeShareLink"].status).toBe("REVOKED");
    const twice = await editor.send(REVOKE_LINK, { id: link.id });
    expect(twice.data?.["revokeShareLink"].status).toBe("REVOKED");
    const changed = await editor.send(UPDATE_LINK, {
      id: link.id,
      input: { label: "x" },
    });
    expect(codeOf(changed)).toBe("links.errors.not-found");
  });

  test("an administrator lists and revokes a link of a tree they have no role in", async () => {
    const area = await linksArea();
    const { link } = await area.create(area.owner);
    const admin = await area.member("ADMIN");
    const listed = await admin.send(LIST_LINKS);
    expect(listed.data?.["shareLinks"].links).toMatchObject([{ id: link.id }]);
    const revoked = await admin.send(REVOKE_LINK, { id: link.id });
    expect(revoked.data?.["revokeShareLink"].status).toBe("REVOKED");
  });

  test("another member and another workspace see nothing of it", async () => {
    const area = await linksArea();
    const { link } = await area.create(area.owner);
    const other = await area.member();
    expect((await other.send(LIST_LINKS)).data?.["shareLinks"].links).toEqual(
      [],
    );
    expect(codeOf(await other.send(REVOKE_LINK, { id: link.id }))).toBe(
      "links.errors.not-found",
    );

    const elsewhere = await area.w.workspaceOf();
    const at = { workspace: elsewhere.id };
    const listed = await area.w.send(elsewhere.owner, LIST_LINKS, at);
    expect(listed.data?.["shareLinks"].links).toEqual([]);
    const revoked = await area.w.send(elsewhere.owner, REVOKE_LINK, {
      ...at,
      variables: { id: link.id },
    });
    expect(codeOf(revoked)).toBe("links.errors.not-found");
    const created = await area.w.send(elsewhere.owner, CREATE_LINK, {
      ...at,
      variables: { input: { nodeId: area.folder.id } },
    });
    expect(codeOf(created)).toBe("shares.errors.not-found");
    const outsider = await area.w.send(elsewhere.owner, LIST_LINKS, area.at);
    expect(outsider.data).toBeFalsy();
    const anonymous = await area.w.send(null, LIST_LINKS, area.at);
    expect(anonymous.response.status).toBe(401);
  });

  test("the list pages, newest first", async () => {
    const area = await linksArea();
    const first = await area.create(area.owner, { label: "first" });
    const second = await area.create(area.owner, { label: "second" });
    const page = await area.owner.send(LIST_LINKS, { first: 1 });
    const { links, pageInfo } = page.data?.["shareLinks"] ?? {};
    expect(links).toMatchObject([{ id: second.link.id }]);
    expect(pageInfo.hasNextPage).toBe(true);
    const next = await area.owner.send(LIST_LINKS, {
      first: 1,
      after: pageInfo.endCursor,
    });
    expect(next.data?.["shareLinks"].links).toMatchObject([
      { id: first.link.id },
    ]);
    const bad = await area.owner.send(LIST_LINKS, { after: "nonsense" });
    expect(codeOf(bad)).toBe("validation.errors.invalid-cursor");
  });

  test("the list keeps the links of one status, and binds its cursor to it", async () => {
    const area = await linksArea();
    const kept = await area.create(area.owner, { label: "kept" });
    const other = await area.create(area.owner, { label: "other" });
    const gone = await area.create(area.owner, { label: "gone" });
    await area.owner.send(REVOKE_LINK, { id: gone.link.id });
    const list = async (variables: Record<string, unknown>) =>
      (await area.owner.send(LIST_LINKS, variables)).data?.["shareLinks"];
    const ids = async (status: string) =>
      (await list({ status })).links.map((link: { id: string }) => link.id);
    expect(await ids("ACTIVE")).toEqual([other.link.id, kept.link.id]);
    expect(await ids("REVOKED")).toEqual([gone.link.id]);
    expect(await ids("EXPIRED")).toEqual([]);
    const page = await list({ status: "ACTIVE", first: 1 });
    const crossed = await area.owner.send(LIST_LINKS, {
      status: "REVOKED",
      after: page.pageInfo.endCursor,
    });
    expect(codeOf(crossed)).toBe("validation.errors.invalid-cursor");
  });
});
