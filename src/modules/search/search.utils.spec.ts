import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import {
  contentWordOf,
  matchedAs,
  matchOf,
  snippetOf,
  wordPatterns,
} from "./search.utils";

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

describe("a hit found in the text of a file", () => {
  const node = { name: "Bilan.txt", tags: ["finance"], blobKey: "k1" };

  test("shows the first word neither the name nor a tag holds", () => {
    expect(contentWordOf("bilan contrat", node.name, node.tags)).toBe(1);
    expect(contentWordOf("bilan finan", node.name, node.tags)).toBe(-1);
  });

  test("answers the passage of that word, and null without one", () => {
    const passages = new Map([["k1", [null, "le\ncontrat signé"]]]);
    expect(matchedAs(5, "bilan contrat", node, passages)).toEqual({
      matchedIn: "CONTENT",
      snippet: "le contrat signé",
    });
    expect(matchedAs(5, "bilan contrat", node, new Map())).toEqual({
      matchedIn: "CONTENT",
      snippet: null,
    });
  });
});
