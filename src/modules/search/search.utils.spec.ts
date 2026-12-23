import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { matchOf, snippetOf, wordPatterns } from "./search.utils";

const input = {
  query: "report",
  families: [],
  tags: [],
  folderId: null,
  ownership: null,
  modifiedFrom: null,
  modifiedTo: null,
};

describe("the search query pieces", () => {
  test("keep the first four words", () => {
    expect(wordPatterns("one two three four five")).toHaveLength(4);
  });

  test("scope to the caller alone without a grant", () => {
    const match = matchOf(input, "me", []);
    expect(match["$and"][1]).toEqual({ $or: [{ ownerId: "me" }] });
  });

  test("scope to the granted nodes and what is under them", () => {
    const granted = [new ObjectId()];
    const match = matchOf(input, "me", granted);
    expect(match["$and"][1]).toEqual({
      $or: [
        { ownerId: "me" },
        { _id: { $in: granted } },
        { ancestors: { $in: granted } },
      ],
    });
  });

  test("show the matching tags, at most 200 characters", () => {
    expect(snippetOf("fin", ["finance", "draft", "final"])).toBe(
      "finance, final",
    );
    const long = Array.from(
      { length: 10 },
      (_, i) => `fin${"x".repeat(40)}${i}`,
    );
    expect(snippetOf("fin", long)).toHaveLength(200);
    expect(snippetOf("zzz", ["finance"])).toBeNull();
  });
});
