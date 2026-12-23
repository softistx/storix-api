import { describe, expect, test } from "bun:test";
import type { Context } from "@/http/context";
import { languageValue, loaded } from "./translations.utils";

describe("translations utils", () => {
  test("loaded answers the translations boot handed in, and fails without", () => {
    const translations = {};
    expect(loaded({ translations } as unknown as Context)).toBe(
      translations as never,
    );
    expect(() => loaded({} as Context)).toThrow("not loaded");
  });

  test("languageValue is FR for fr and EN for anything else", () => {
    expect(languageValue("fr")).toBe("FR");
    expect(languageValue("en")).toBe("EN");
    expect(languageValue("de")).toBe("EN");
  });
});
