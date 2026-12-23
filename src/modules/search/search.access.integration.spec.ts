import { describe, expect, test } from "bun:test";
import { searchArea } from "../../../test/search.harness";

// Who finds what: the search runs in the caller's scope.
describe("the scope of a search", () => {
  test("finds the owner's files and folders, never a root", async () => {
    const a = await searchArea();
    const folder = await a.owner.folder(a.root.id, "Ledger 2026");
    await a.file(folder, "ledger.txt");
    const found = await a.names(a.workspace.owner, "ledger");
    expect(found.toSorted()).toEqual(["Ledger 2026", "ledger.txt"]);
    expect(await a.names(a.workspace.owner, "files")).toEqual([]);
  });

  test("shows a stranger and an admin without a grant nothing", async () => {
    const a = await searchArea();
    await a.file(a.root, "ledger.txt");
    for (const role of ["MEMBER", "ADMIN"] as const) {
      const other = await a.w.join(a.workspace, role);
      expect(await a.names(other.user, "ledger"), role).toEqual([]);
    }
  });

  test("shows a member a file granted to them, then not once revoked", async () => {
    const a = await searchArea();
    const id = await a.file(a.root, "ledger.txt");
    const member = await a.w.join(a.workspace, "MEMBER");
    const grant = await a.share(id, "MEMBER", member.memberId);
    expect(await a.names(member.user, "ledger")).toEqual(["ledger.txt"]);
    await a.unshare(id, grant);
    expect(await a.names(member.user, "ledger")).toEqual([]);
  });

  test("shows a team's members what the team is granted", async () => {
    const a = await searchArea();
    const id = await a.file(a.root, "ledger.txt");
    const member = await a.w.join(a.workspace, "MEMBER");
    await a.share(id, "TEAM", await a.team([member.memberId]));
    expect(await a.names(member.user, "ledger")).toEqual(["ledger.txt"]);
  });

  test("reaches under a granted folder, and names only a readable parent", async () => {
    const a = await searchArea();
    const shared = await a.owner.folder(a.root.id, "Shared ledger");
    const deep = await a.owner.folder(shared.id, "Deep");
    await a.file(deep, "ledger.txt");
    const member = await a.w.join(a.workspace, "MEMBER");
    await a.share(shared.id, "MEMBER", member.memberId);
    const { hits } = await a.search(member.user, "ledger");
    expect(
      Object.fromEntries(
        hits.map((h) => [h.node.name, h.parent?.name ?? null]),
      ),
    ).toEqual({ "ledger.txt": "Deep", "Shared ledger": null });
    const own = await a.search(a.workspace.owner, "ledger.txt");
    expect(own.hits[0]?.parent?.name).toBe("Deep");
  });

  test("leaves out a trashed file and what is under a trashed folder", async () => {
    const a = await searchArea();
    const gone = await a.file(a.root, "ledger gone.txt");
    const folder = await a.owner.folder(a.root.id, "Old");
    const sub = await a.owner.folder(folder.id, "Sub");
    await a.file(sub, "ledger nested.txt");
    const member = await a.w.join(a.workspace, "MEMBER");
    await a.share(sub.id, "MEMBER", member.memberId);
    await a.trash(gone);
    expect(await a.names(member.user, "ledger")).toEqual(["ledger nested.txt"]);
    await a.trash(folder.id);
    for (const user of [a.workspace.owner, member.user]) {
      expect(await a.names(user, "ledger")).toEqual([]);
    }
  });

  test("never crosses workspaces", async () => {
    const a = await searchArea();
    await a.file(a.root, "ledger.txt");
    const other = await a.w.workspaceOf();
    const refused = await a.send(other.owner, { query: "ledger" });
    expect(refused.errors?.[0]?.extensions?.["code"]).toBeDefined();
    const own = await a.w.send(
      other.owner,
      `{ search(query: "ledger") { hits { node { id } } } }`,
      { workspace: other.id },
    );
    expect(own.data?.["search"]).toEqual({ hits: [] });
  });
});
