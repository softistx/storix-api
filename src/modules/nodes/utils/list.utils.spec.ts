import { describe, expect, test } from "bun:test";
import {
  after,
  familiesOf,
  narrowingOf,
  orderOf,
  pageNodes,
} from "./list.utils";

describe("familiesOf", () => {
  test("keeps the known families, once each", () => {
    expect(familiesOf(["IMAGE", "IMAGE", "NOPE", "PDF"])).toEqual([
      "IMAGE",
      "PDF",
    ]);
    expect(familiesOf(null)).toEqual([]);
  });
});

describe("narrowingOf", () => {
  test("has no clause when nothing narrows the list", () => {
    const none = { clauses: [], scope: [[], [], ""] };
    expect(narrowingOf(null)).toEqual(none);
    expect(narrowingOf({ families: [], tags: [], name: "  " })).toEqual(none);
  });

  test("adds one clause per type, family, tags and name", () => {
    const [type, family, tags, name] = narrowingOf({
      type: "FILE",
      families: ["IMAGE"],
      tags: ["a"],
      name: "x",
    }).clauses;
    expect(type).toEqual({ type: "FILE" });
    expect(family).toEqual({ family: { $in: ["IMAGE"] } });
    expect(tags).toEqual({ tags: { $all: ["a"] } });
    expect(name).toEqual({ $and: [{ $or: [{ name: expect.any(RegExp) }] }] });
  });

  test("a name of punctuation alone narrows nothing", () => {
    expect(narrowingOf({ name: ".*(" }).clauses).toEqual([]);
  });

  test("the scope ignores the order of the filter and tells types apart", () => {
    const scope = (filter: Parameters<typeof narrowingOf>[0]) =>
      narrowingOf(filter).scope;
    expect(scope({ tags: ["b", "a", "b"] })).toEqual([[], ["a", "b"], ""]);
    expect(scope({ type: "FILE" })).toEqual([[], [], "", "type:FILE"]);
  });
});

describe("narrowingOf, the typed name", () => {
  // Whether a stored name passes the name clause.
  const finds = (typed: string, name: string) => {
    const clause = narrowingOf({ name: typed }).clauses[0] as {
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
