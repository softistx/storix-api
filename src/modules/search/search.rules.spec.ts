import { describe, expect, test } from "bun:test";
import { checkQuery } from "./search.rules";

describe("a search query", () => {
  test("is trimmed and its spaces made one", () => {
    expect(checkQuery("  annual \t  report ")).toBe("annual report");
  });

  test("is refused under two characters or with nothing to search", () => {
    for (const raw of ["", "  ", "a", " a ", "--", "?! *"]) {
      expect(checkQuery(raw), JSON.stringify(raw)).toBeNull();
    }
  });
});
