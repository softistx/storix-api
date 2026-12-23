import { describe, expect, test } from "bun:test";
import { catalogue, noticeTypes } from "./notifications.catalogue";

describe("the notice catalogue", () => {
  test("holds the three events, each mailed by default", () => {
    expect(noticeTypes).toEqual(["share", "role-changed", "quota"]);
    for (const type of noticeTypes) {
      expect(catalogue.types[type].defaults?.mail).toBe(true);
    }
  });

  test("the types that name people and files are sensitive", () => {
    expect(catalogue.types.share.sensitive).toBe(true);
    expect(catalogue.types["role-changed"].sensitive).toBe(true);
    expect(catalogue.types.quota.sensitive).toBeUndefined();
  });
});
