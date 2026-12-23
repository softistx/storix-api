import { describe, expect, test } from "bun:test";
import { hashToken, hintOf, newToken } from "./token.utils";

describe("link tokens", () => {
  test("256 random bits in base64url", () => {
    const token = newToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newToken()).not.toBe(token);
  });

  test("the hash and the hint", () => {
    expect(hashToken("abcdef")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken("abcdef")).not.toContain("abcdef");
    expect(hintOf("abcdef")).toBe("cdef");
  });
});
