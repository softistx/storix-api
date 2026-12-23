import { describe, expect, test } from "bun:test";
import { acceptable, acceptList, accepts } from "./accept.rules";

describe("accept rules", () => {
  test("stores the list lower case, trimmed and without repeats", () => {
    expect(acceptList([" Image/PNG", "image/png"])).toEqual(["image/png"]);
    expect(acceptList(undefined)).toEqual([]);
  });

  test("takes exact types and families only", () => {
    expect(acceptable(["image/png", "image/*"])).toBe(true);
    expect(acceptable(["png"])).toBe(false);
    expect(acceptable(["*/*"])).toBe(false);
  });

  test("a family takes only types that are sniffed", () => {
    const sniffable = (type: string) => type === "image/png";
    expect(accepts([], "a/b", sniffable)).toBe(true);
    expect(accepts(["image/*"], "image/png", sniffable)).toBe(true);
    expect(accepts(["image/*"], "image/x-new", sniffable)).toBe(false);
    expect(accepts(["text/plain"], "text/plain", sniffable)).toBe(true);
    expect(accepts(["text/plain"], "text/html", sniffable)).toBe(false);
  });
});
