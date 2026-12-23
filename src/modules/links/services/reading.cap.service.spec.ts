import { describe, expect, test } from "bun:test";
import {
  SHARE_LINK,
  visitorWorld,
} from "../../../../test/links.visitor.harness";

const t = visitorWorld();

async function capped(maxDownloads: number) {
  const a = await t.area();
  const one = await t.file(a, a.folder.id, "one.txt", "0123456789");
  const two = await t.file(a, a.folder.id, "two.txt", "abcdefghij");
  const { token, link } = await a.create(a.owner, { maxDownloads });
  const row = async () =>
    (await a.stored()).rows.find((r) => String(r["_id"]) === link.id);
  return { a, one, two, token, row };
}

describe("a link's download cap", () => {
  test("holds under concurrent downloads", async () => {
    const { one, token, row } = await capped(3);
    const grants = [];
    for (let i = 0; i < 8; i++) grants.push(await t.open(token));

    const answers = await Promise.all(
      grants.map((grant) => t.media(one.key, grant)),
    );

    expect(answers.filter((r) => r.status === 200)).toHaveLength(3);
    expect(answers.filter((r) => r.status === 404)).toHaveLength(5);
    expect((await row())?.["downloads"]).toBe(3);
    expect((await row())?.["lastUsedAt"]).toBeInstanceOf(Date);
  });

  test("counts a grant's file once, whatever its ranges, repeats and HEADs", async () => {
    const { one, token, row } = await capped(5);
    const grant = await t.open(token);

    await t.media(one.key, grant, { method: "HEAD" });
    expect((await row())?.["downloads"]).toBe(0);
    await Promise.all(
      ["0-1", "2-3", "4-5"].map((range) =>
        t.media(one.key, grant, { headers: { range: `bytes=${range}` } }),
      ),
    );
    await t.media(one.key, grant);

    expect((await row())?.["downloads"]).toBe(1);
  });

  test("counts no rendition, and refuses one of an uncounted file once spent", async () => {
    const { a, one, two, token, row } = await capped(1);
    await t.rendition(a, one.key, "thumb", "small one");
    await t.rendition(a, two.key, "thumb", "small two");
    const grant = await t.open(token);

    const thumb = await t.media(`${two.key}/thumb`, grant);
    expect(thumb.status).toBe(200);
    expect(await thumb.text()).toBe("small two");
    expect(thumb.headers.get("cache-control")).toBe("no-store");
    expect((await row())?.["downloads"]).toBe(0);

    await t.media(one.key, grant);

    expect((await t.media(`${one.key}/thumb`, grant)).status).toBe(200);
    expect((await t.media(`${two.key}/thumb`, grant)).status).toBe(404);
  });

  test("keeps a counted file readable once spent, and nothing else", async () => {
    const { a, one, two, token } = await capped(1);
    const grant = await t.open(token);
    expect((await t.media(one.key, grant)).status).toBe(200);

    const later = await t.media(one.key, grant, {
      headers: { range: "bytes=5-9" },
    });

    expect(later.status).toBe(206);
    expect((await t.media(two.key, grant)).status).toBe(404);
    const shown = await t.ask(SHARE_LINK, { token });
    expect(a.w.codeOf(shown)).toBe("links.errors.not-found");
  });
});
