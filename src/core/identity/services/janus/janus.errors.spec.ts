import { describe, expect, test } from "bun:test";
import { JanusError, StoreFailure } from "@softistx/janus";
import { authCall, fromJanus } from "./janus.errors";

const unavailable = {
  extensions: {
    code: "identity.errors.unavailable",
    http: { status: 503 },
  },
};

const janusError = (code: JanusError["code"]) =>
  Object.assign(new JanusError("refused"), { code });

describe("fromJanus", () => {
  test("two writes of one account at once are a 503, to try again", () => {
    expect(fromJanus(janusError("VERSION_CONFLICT"))).toMatchObject(
      unavailable,
    );
  });

  test("an inactive or unknown account is forbidden", () => {
    for (const code of ["USER_INACTIVE", "NOT_FOUND"] as const)
      expect(fromJanus(janusError(code))?.extensions["code"]).toBe(
        "auth.errors.forbidden",
      );
  });
});

describe("authCall", () => {
  test("a conflict and a store that cannot answer are both a 503", async () => {
    for (const error of [
      janusError("VERSION_CONFLICT"),
      new StoreFailure("down"),
    ])
      await expect(authCall(() => Promise.reject(error))).rejects.toMatchObject(
        unavailable,
      );
  });
});
