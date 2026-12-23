import { describe, expect, test } from "bun:test";
import {
  againstPolicy,
  checkDrop,
  dropClosed,
  dropLimit,
  linkLocked,
  linkNotFound,
  linkUnavailable,
  wrongPassword,
} from "./links.errors";

describe("links errors", () => {
  test("a drop link's refusals carry no figure", () => {
    for (const [error, code] of [
      [dropLimit(), "links.errors.drop-limit"],
      [dropClosed(), "links.errors.drop-closed"],
    ] as const) {
      expect(error.extensions).toEqual({ code, http: { status: 409 } });
    }
  });

  test("checkDrop passes what the mode takes and refuses the rest", () => {
    const view = { mode: "VIEW", nodeType: "FILE" } as const;
    expect(() => checkDrop(view, {})).not.toThrow();
    expect(() => checkDrop(view, { maxFiles: 1 })).toThrow();
  });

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
