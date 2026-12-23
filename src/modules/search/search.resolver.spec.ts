import { describe, expect, test } from "bun:test";
import { searchArea } from "../../../test/search.harness";

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

describe("what a search matches", () => {
  test("finds words inside a word, in any order, accents and case aside", async () => {
    const a = await searchArea();
    await a.file(a.root, "Réunion Martin.txt");
    for (const query of ["artin", "martin reunion", "RÉUN"]) {
      expect(await a.names(a.workspace.owner, query), query).toEqual([
        "Réunion Martin.txt",
      ]);
    }
    expect(await a.names(a.workspace.owner, "martin paul")).toEqual([]);
  });

  test("lets one word hit the name and another a tag, and says where", async () => {
    const a = await searchArea();
    await a.file(a.root, "budget.txt", { tags: ["marketing", "draft"] });
    const [byTag] = (await a.search(a.workspace.owner, "budget market")).hits;
    expect(byTag).toMatchObject({ matchedIn: "TAG", snippet: "marketing" });
    const [byName] = (await a.search(a.workspace.owner, "budget")).hits;
    expect(byName).toMatchObject({ matchedIn: "NAME", snippet: null });
  });

  test("ranks a name start, then every word in the name, then tags, then the newest", async () => {
    const a = await searchArea();
    await a.file(a.root, "tagged.txt", { tags: ["plan"], updatedAt: day(9) });
    await a.file(a.root, "old inside plan.txt", { updatedAt: day(1) });
    await a.file(a.root, "new inside plan.txt", { updatedAt: day(2) });
    await a.file(a.root, "Plän of work.txt", { updatedAt: day(1) });
    expect(await a.names(a.workspace.owner, "plan")).toEqual([
      "Plän of work.txt",
      "new inside plan.txt",
      "old inside plan.txt",
      "tagged.txt",
    ]);
  });

  test("refuses a query too short or with nothing to search", async () => {
    const a = await searchArea();
    for (const query of [" a ", "--"]) {
      const result = await a.send(a.workspace.owner, { query });
      expect(result.errors?.[0]?.extensions, query).toMatchObject({
        code: "search.errors.query-too-short",
      });
    }
  });
});

describe("the filters of a search", () => {
  test("narrows by family and tags, leaving folders out", async () => {
    const a = await searchArea();
    await a.owner.folder(a.root.id, "photo folder");
    await a.file(a.root, "photo.png", { family: "IMAGE", tags: ["a", "b"] });
    await a.file(a.root, "photo.pdf", { family: "PDF", tags: ["a"] });
    const owner = a.workspace.owner;
    expect(
      await a.names(owner, "photo", { filter: { families: ["IMAGE"] } }),
    ).toEqual(["photo.png"]);
    expect(
      await a.names(owner, "photo", { filter: { tags: ["A", "b"] } }),
    ).toEqual(["photo.png"]);
    expect(await a.names(owner, "photo")).toHaveLength(3);
  });

  test("narrows by the date of the last change, from included, to excluded", async () => {
    const a = await searchArea();
    for (const n of [1, 2, 3]) {
      await a.file(a.root, `note ${n}`, { updatedAt: day(n) });
    }
    const filter = { modifiedFrom: day(2), modifiedTo: day(3) };
    expect(await a.names(a.workspace.owner, "note", { filter })).toEqual([
      "note 2",
    ]);
  });

  test("tells the caller's own from what is shared with them", async () => {
    const a = await searchArea();
    const id = await a.file(a.root, "note shared");
    const member = await a.w.join(a.workspace, "MEMBER");
    await a.share(id, "MEMBER", member.memberId);
    const root = await a.as(member.user).root();
    await a.as(member.user).folder(root.id, "note mine");
    const mine = await a.names(member.user, "note", {
      filter: { ownership: "MINE" },
    });
    expect(mine).toEqual(["note mine"]);
    const shared = await a.names(member.user, "note", {
      filter: { ownership: "SHARED" },
    });
    expect(shared).toEqual(["note shared"]);
  });

  test("keeps a folder's subtree, within the scope, and hides an unreadable folder", async () => {
    const a = await searchArea();
    const folder = await a.owner.folder(a.root.id, "note folder");
    const sub = await a.owner.folder(folder.id, "sub");
    await a.file(sub, "note in");
    await a.file(a.root, "note out");
    const filter = { folderId: folder.id };
    expect(await a.names(a.workspace.owner, "note", { filter })).toEqual([
      "note in",
    ]);
    const member = await a.w.join(a.workspace, "MEMBER");
    const refused = await a.send(member.user, { query: "note", filter });
    expect(refused.errors?.[0]?.extensions?.["code"]).toBe(
      "nodes.errors.not-found",
    );
    await a.share(sub.id, "MEMBER", member.memberId);
    expect(
      await a.names(member.user, "note", { filter: { folderId: sub.id } }),
    ).toEqual(["note in"]);
  });
});

describe("the pages of a search", () => {
  test("follow each other with equal dates, none twice, none skipped", async () => {
    const a = await searchArea();
    const same = { updatedAt: day(1) };
    for (let n = 0; n < 7; n++) {
      const name = n % 2 ? `note ${n}` : `a note ${n}`;
      await a.file(a.root, name, same);
    }
    const seen: string[] = [];
    let after: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof a.search>> = await a.search(
        a.workspace.owner,
        "note",
        { first: 2, after },
      );
      seen.push(...page.hits.map((h) => h.node.name));
      expect(page.pageInfo.hasPreviousPage).toBe(after !== null);
      after = page.pageInfo.endCursor;
    } while (after !== null);
    expect(seen).toEqual([
      "note 5",
      "note 3",
      "note 1",
      "a note 6",
      "a note 4",
      "a note 2",
      "a note 0",
    ]);
  });

  test("refuses the cursor of another search", async () => {
    const a = await searchArea();
    await a.file(a.root, "note 1");
    await a.file(a.root, "note 2");
    const page = await a.search(a.workspace.owner, "note", { first: 1 });
    const result = await a.send(a.workspace.owner, {
      query: "not",
      after: page.pageInfo.endCursor,
    });
    expect(result.errors?.[0]?.extensions?.["code"]).toBe(
      "validation.errors.invalid-cursor",
    );
  });
});
