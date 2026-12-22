import { describe, expect, test } from "bun:test";
import { sameAddress } from "./clavix.accounts.utils";

describe("sameAddress", () => {
  test("case and surrounding spaces do not count", () => {
    expect(sameAddress(" Ada@Example.org ", "ada@example.org")).toBe(true);
  });

  test("another address is another one", () => {
    expect(sameAddress("ada@example.org", "ada+x@example.org")).toBe(false);
  });
});
