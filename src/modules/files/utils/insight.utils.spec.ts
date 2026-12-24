import { describe, expect, test } from "bun:test";
import { monthOf, nextMonthOf, sanitisedInsight } from "./insight.utils";

const answer = { tags: [], text: "", language: "", description: "" };

describe("a model's answer", () => {
  test("tags: controls dropped, spaces collapsed, unique, at most 12", () => {
    const tags = ["  a \n\t b ", "Été", "ete", "", "\u0007", "y".repeat(50)];
    expect(sanitisedInsight({ ...answer, tags }).tags).toEqual([
      "a b",
      "Été",
      "y".repeat(40),
    ]);
    const many = Array.from({ length: 500 }, (_, i) => `t${i}`);
    expect(sanitisedInsight({ ...answer, tags: many }).tags).toHaveLength(12);
  });

  test("the text keeps its lines and drops bidi overrides", () => {
    const text = "  one\u202E  two\u0000\n\n\n  three  ";
    expect(sanitisedInsight({ ...answer, text }).text).toBe("one two\nthree");
  });

  test("the description and the language are cut", () => {
    const read = sanitisedInsight({
      ...answer,
      description: "d".repeat(900),
      language: "l".repeat(90),
    });
    expect(read.description).toHaveLength(300);
    expect(read.language).toHaveLength(35);
  });

  test("the months are UTC", () => {
    const now = new Date("2026-12-31T23:30:00Z");
    expect(monthOf(now)).toBe("2026-12");
    expect(nextMonthOf(now).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});
