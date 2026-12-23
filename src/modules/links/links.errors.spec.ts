import { describe, expect, test } from "bun:test";
import {
  againstPolicy,
  linkLocked,
  linkNotFound,
  linkUnavailable,
  wrongPassword,
} from "./links.errors";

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
    expect(wrongPassword().extensions).toEqual({
      code: "links.errors.password",
      http: { status: 403 },
      field: "password",
    });
    expect(linkUnavailable().extensions).toEqual({
      code: "links.errors.unavailable",
      http: { status: 503 },
    });
  });

  test("a locked link says how long in seconds and minutes", () => {
    expect(linkLocked(61).extensions).toEqual({
      code: "links.errors.locked",
      params: { minutes: 2 },
      http: { status: 429 },
      retryAfter: 61,
    });
  });
});
