import { describe, expect, test } from "bun:test";
import { exactOrigin, originsOf } from "./origin.utils";

describe("exactOrigin", () => {
  test("normalises an https origin, and http for this machine", () => {
    expect(exactOrigin(" HTTPS://Shop.Example:443/ ")).toBe(
      "https://shop.example",
    );
    expect(exactOrigin("http://localhost:5173")).toBe("http://localhost:5173");
    expect(exactOrigin("http://127.0.0.1")).toBe("http://127.0.0.1");
    expect(exactOrigin("http://[::1]:80")).toBe("http://[::1]");
  });

  test.each([
    "*",
    "null",
    "shop.example",
    "http://shop.example",
    "https://*.shop.example",
    "https://user@shop.example",
    "https://shop.example/path",
    "https://shop.example?x=1",
    "https://shop.example#x",
    "https://shop.example\\@other.example",
    "ftp://shop.example",
    "https://",
  ])("refuses %s", (raw) => {
    expect(exactOrigin(raw)).toBeNull();
  });
});

describe("originsOf", () => {
  test("drops repeats once normalised", () => {
    expect(originsOf(["https://a.example", "https://A.example:443"])).toEqual([
      "https://a.example",
    ]);
  });
});
