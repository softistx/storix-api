import { describe, expect, test } from "bun:test";
import { againstPolicy, linkNotFound } from "./links.errors";

describe("links errors", () => {
  test("codes, statuses and fields", () => {
    expect(linkNotFound().extensions).toEqual({
      code: "links.errors.not-found",
      http: { status: 404 },
    });
    expect(againstPolicy("password").extensions).toEqual({
      code: "links.errors.policy",
      http: { status: 400 },
      field: "password",
    });
  });
});
