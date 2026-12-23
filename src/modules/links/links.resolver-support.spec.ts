import { describe, expect, test } from "bun:test";
import { encodeCursor } from "@/modules/nodes/public";
import { afterOf } from "./links.resolver-support";

const id = "0123456789abcdef01234567";

describe("the cursor of shareLinks", () => {
  test("gives back the id it was made from", () => {
    expect(afterOf("links:a", encodeCursor("links:a", [id]))).toBe(id);
  });

  test("is refused for another scope, or when it holds no id", () => {
    for (const after of [
      encodeCursor("links:b", [id]),
      encodeCursor("links:a", ["nonsense"]),
      "nonsense",
    ]) {
      expect(() => afterOf("links:a", after)).toThrow();
    }
  });
});
