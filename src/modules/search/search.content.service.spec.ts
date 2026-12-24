import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { filesMongo } from "@/modules/files/public";
import { searchArea } from "../../../test/search.harness";

// The search over the text of files: scope first, the three ranks, snippets.
// The texts are written straight to the database, as the extraction leaves them.

let keys = 0;

async function area() {
  const s = await searchArea();
  const texts = filesMongo(s.mongo).db.fileTexts;
  const holding = async (
    name: string,
    text: string,
    extra: { tags?: string[]; updatedAt?: Date } = {},
  ) => {
    const key = `text-${++keys}`;
    const doc = { ...s.row(s.root, name, extra), blobKey: key };
    await s.insert([doc]);
    await texts.raw.insertOne({
      key,
      status: "extracted",
      text,
      truncated: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never);
    return doc._id.toHexString();
  };
  return { ...s, holding };
}

describe("search in the text of files", () => {
  test("finds a word held only by the text, inside words, accents aside", async () => {
    const a = await area();
    await a.holding("rapport.txt", "Bilan financier\ndu Trimestre écoulé");
    const { hits } = await a.search(a.workspace.owner, "ecoule rimest");
    expect(hits).toMatchObject([
      {
        matchedIn: "CONTENT",
        snippet: "Bilan financier du Trimestre écoulé",
      },
    ]);
  });

  test("words split between the name, a tag and the text all count", async () => {
    const a = await area();
    await a.holding("contrat.txt", "signé à Lyon", { tags: ["juridique"] });
    expect(
      (await a.search(a.workspace.owner, "lyon contrat jurid")).hits,
    ).toMatchObject([{ matchedIn: "CONTENT", snippet: "signé à Lyon" }]);
    expect(await a.names(a.workspace.owner, "lyon absent")).toEqual([]);
  });

  test("the snippet is a passage around the match, at most 200 characters", async () => {
    const a = await area();
    await a.holding(
      "long.txt",
      `${"avant ".repeat(100)}aiguille ${"après ".repeat(100)}`,
    );
    const [hit] = (await a.search(a.workspace.owner, "aiguille")).hits;
    expect(hit?.snippet).toContain("aiguille");
    expect(Array.from(hit?.snippet ?? "").length).toBeLessThanOrEqual(200);
  });

  test("another member's text is neither matched nor returned until shared, and a revoked share stops at once", async () => {
    const a = await area();
    const id = await a.holding("secret.txt", "mot confidentiel");
    const joined = await a.w.join(a.workspace, "MEMBER");
    const member = joined.user;
    expect((await a.search(member, "confidentiel")).hits).toEqual([]);
    const grant = await a.share(id, "MEMBER", joined.memberId);
    expect(await a.names(member, "confidentiel")).toEqual(["secret.txt"]);
    await a.unshare(id, grant);
    expect((await a.search(member, "confidentiel")).hits).toEqual([]);
  });

  test("a trashed file stops matching", async () => {
    const a = await area();
    const id = await a.holding("old.txt", "périmé");
    await a.mongo.db.nodes.raw.updateOne(
      { _id: new ObjectId(id) },
      { $set: { trashedAt: new Date() } },
      { bypassDocumentValidation: true },
    );
    expect(await a.names(a.workspace.owner, "perime")).toEqual([]);
  });

  test("pages across the name, tag and content ranks without a gap or a repeat", async () => {
    const a = await area();
    const at = (n: number) => ({ updatedAt: new Date(2026, 0, n) });
    await a.holding("lune.txt", "x", at(1));
    await a.holding("la lune.txt", "x", at(2));
    await a.holding("b.txt", "x", { ...at(3), tags: ["lune"] });
    await a.holding("c.txt", "la lune", at(4));
    await a.holding("d.txt", "une autre lune", at(5));
    const seen: string[] = [];
    let after: string | null = null;
    do {
      const page = await a.search(a.workspace.owner, "lune", {
        first: 2,
        after,
      });
      seen.push(...page.hits.map((h) => `${h.node.name}:${h.matchedIn}`));
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    expect(seen).toEqual([
      "lune.txt:NAME",
      "la lune.txt:NAME",
      "b.txt:TAG",
      "d.txt:CONTENT",
      "c.txt:CONTENT",
    ]);
  });
});
