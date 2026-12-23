import { describe, expect, test } from "bun:test";
import { sameHash, stampOf } from "./grant.utils";

describe("grant utils", () => {
  test("the stamp follows the password hash", () => {
    expect(stampOf(null)).toBe(stampOf(null));
    expect(stampOf("a")).not.toBe(stampOf("b"));
    expect(stampOf("a")).not.toBe(stampOf(null));
  });

  test("hashes are equal or not, whatever their length", () => {
    expect(sameHash("abc", "abc")).toBe(true);
    expect(sameHash("abc", "abd")).toBe(false);
    expect(sameHash("abc", "abcd")).toBe(false);
  });
});
