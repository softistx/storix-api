import { describe, expect, test } from "bun:test";
import { appNameOf } from "./name.utils";

const refusal = (raw: string) => {
  try {
    appNameOf(raw);
    return "";
  } catch (error) {
    return JSON.stringify(error);
  }
};

describe("appNameOf", () => {
  test("keeps a name a folder may hold, trimmed", () => {
    expect(appNameOf("  Shop  ")).toBe("Shop");
  });

  test("refuses an empty name and one with a slash, on input.name", () => {
    expect(refusal("   ")).toContain("input.name");
    expect(refusal("a/b")).toContain("input.name");
  });
});
