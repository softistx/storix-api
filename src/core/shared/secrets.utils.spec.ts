import { describe, expect, test } from "bun:test";
import { hashToken, newToken } from "./secrets.utils";

describe("secrets utils", () => {
  test("a token is 256 random bits in base64url", () => {
    const token = newToken();
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(token).not.toBe(newToken());
  });

  test("its hash is the sha256, in hex", () => {
    expect(hashToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
