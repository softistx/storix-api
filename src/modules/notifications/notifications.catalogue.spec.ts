import { describe, expect, test } from "bun:test";
import { catalogue, noticeTypes } from "./notifications.catalogue";

describe("the notice catalogue", () => {
  test("holds the four events, each mailed by default", () => {
    expect(noticeTypes).toEqual([
      "share",
      "role-changed",
      "quota",
      "drop",
      "infected",
    ]);
    for (const type of noticeTypes) {
      expect(catalogue.types[type].defaults?.mail).toBe(true);
    }
  });

  test("no type is sensitive, so the user's choice of previews applies to each", () => {
    for (const type of noticeTypes) {
      expect(catalogue.types[type]).not.toHaveProperty("sensitive");
    }
  });
});
