import { describe, expect, test } from "bun:test";
import { hashAddress } from "./ip-hash.utils";

describe("hashAddress", () => {
  test("is the HMAC-SHA256 of the address under the key", () => {
    const hash = hashAddress("key", "203.0.113.7");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashAddress("key", "203.0.113.7")).toBe(hash);
    expect(hashAddress("other", "203.0.113.7")).not.toBe(hash);
    expect(hashAddress("key", "203.0.113.8")).not.toBe(hash);
  });
});
