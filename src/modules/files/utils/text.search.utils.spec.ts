import { describe, expect, test } from "bun:test";
import { passageOf } from "./text.search.utils";

describe("a passage", () => {
  test("is one line without control characters", () => {
    expect(passageOf("  a\r\n\tb\u0000\u0007c  d ")).toBe("a b c d");
  });

  test("is cut at 200 characters, never inside one", () => {
    const cut = passageOf("😀".repeat(300)) as string;
    expect(Array.from(cut)).toHaveLength(200);
    expect(cut.isWellFormed()).toBeTrue();
  });

  test("is null when nothing is left", () => {
    expect(passageOf(" \n\u0000 ")).toBeNull();
  });
});
