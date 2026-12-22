import { describe, expect, test } from "bun:test";
import { after, familiesOf, filterOf, orderOf, pageNodes } from "./list.utils";

describe("familiesOf", () => {
  test("keeps the known families, once each", () => {
    expect(familiesOf(["IMAGE", "IMAGE", "NOPE", "PDF"])).toEqual([
      "IMAGE",
      "PDF",
    ]);
    expect(familiesOf(null)).toEqual([]);
  });
});

describe("filterOf", () => {
  test("is the live children when nothing narrows it", () => {
    expect(filterOf("p", [], [], "")).toEqual([
      { parentId: "p", trashedAt: null },
    ]);
  });

  test("adds one clause per family, tags and name", () => {
    const [, family, tags, name] = filterOf("p", ["IMAGE"], ["a"], "x");
    expect(family).toEqual({ family: { $in: ["IMAGE"] } });
    expect(tags).toEqual({ tags: { $all: ["a"] } });
    expect(name).toEqual({ $and: [{ $or: [{ name: expect.any(RegExp) }] }] });
  });

  test("a name of punctuation alone narrows nothing", () => {
    expect(filterOf("p", [], [], ".*(")).toHaveLength(1);
  });
});

describe("filterOf, the typed name", () => {
  // Whether a stored name passes the name clause.
  const finds = (typed: string, name: string) => {
    const clause = filterOf("p", [], [], typed)[1] as {
      $and: { $or: { name: RegExp }[] }[];
    };
    return clause.$and.every((word) =>
      word.$or.some((field) => field.name.test(name)),
    );
  };

  test.each([
    ["artin", "Martin"],
    ["dupont marie", "Marie Dupont"],
    ["eleve", "Élève"],
    ["élève", "ELEVE"],
  ])("%p finds %p", (typed, name) => {
    expect(finds(typed, name)).toBe(true);
  });

  test("every word must be found", () => {
    expect(finds("marie zzz", "Marie Dupont")).toBe(false);
  });

  test("keeps the first four words", () => {
    expect(finds("a b c d zzz", "a b c d")).toBe(true);
    expect(finds("a b c zzz", "a b c d")).toBe(false);
  });

  test("reads regex characters as text, never as syntax", () => {
    expect(finds("a.c", "abc")).toBe(true);
    expect(finds("ab+", "abbb")).toBe(true);
    expect(finds("x|abc", "abc")).toBe(false);
  });
});

describe("orderOf", () => {
  test("puts folders first and ends with the id", () => {
    expect(orderOf("SIZE", -1)).toEqual([
      { key: "type", dir: -1 },
      { key: "size", dir: -1 },
      { key: "name", dir: -1 },
      { key: "_id", dir: -1 },
    ]);
  });
});

describe("after", () => {
  test("is one branch per position, equal before and further on the last", () => {
    const order = [
      { key: "type", dir: -1 as const },
      { key: "name", dir: 1 as const },
    ];
    expect(after(order, ["FOLDER", "b"])).toEqual([
      { type: { $lt: "FOLDER" } },
      { type: "FOLDER", name: { $gt: "b" } },
    ]);
  });

  test("a null position has nothing beyond it", () => {
    const order = [{ key: "size", dir: 1 as const }];
    expect(after(order, [null])).toEqual([]);
  });
});

describe("pageNodes", () => {
  const rows = [{ name: "a" }, { name: "b" }, { name: "c" }];
  const find = async (query: { limit: number }) => rows.slice(0, query.limit);
  const page = (first: number, after?: string | null) => ({
    base: [{}],
    order: orderOf("NAME", 1).slice(0, 2),
    scope: "s",
    first,
    after,
  });

  test("keeps `first` nodes and a cursor when more follow", async () => {
    const out = await pageNodes(find as never, page(2));
    expect(out.items).toEqual([{ name: "a" }, { name: "b" }]);
    expect(out.endCursor).not.toBeNull();
  });

  test("has no cursor on the last page", async () => {
    const out = await pageNodes(find as never, page(3));
    expect(out.items).toHaveLength(3);
    expect(out.endCursor).toBeNull();
  });

  test("refuses a cursor of another scope", async () => {
    const out = await pageNodes(find as never, page(2));
    const wrong = { ...page(2, out.endCursor), scope: "other" };
    await expect(pageNodes(find as never, wrong)).rejects.toThrow();
  });
});
