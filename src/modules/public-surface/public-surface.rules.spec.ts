import { describe, expect, test } from "bun:test";
import { bearerOf, persistedCall } from "./public-surface.rules";

const operations = { one: "query one { a }" };

describe("bearerOf", () => {
  test("reads a scoped token and nothing else", () => {
    expect(bearerOf("Bearer stxt_abc")).toBe("stxt_abc");
    for (const header of [null, "", "Bearer other", "Basic stxt_abc"]) {
      expect(bearerOf(header)).toBe("");
    }
  });
});

describe("persistedCall", () => {
  test("answers the registered source and its variables", () => {
    expect(persistedCall({ id: "one" }, operations)).toEqual({
      source: "query one { a }",
      variables: {},
    });
  });

  test("refuses a query, an unknown id and an inherited name", () => {
    for (const body of [
      null,
      { query: "{ a }" },
      { id: "one", query: "{ a }" },
      { id: "two" },
      { id: "constructor" },
      { id: "one", variables: [] },
    ]) {
      expect(persistedCall(body, operations)).toBeNull();
    }
  });
});
