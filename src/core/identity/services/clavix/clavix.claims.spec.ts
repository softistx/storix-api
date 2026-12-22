import { describe, expect, test } from "bun:test";
import { authenticatedAtOf, secondFactorOf } from "./clavix.claims";

describe("authenticatedAtOf", () => {
  test("reads auth_time, in seconds", () => {
    expect(authenticatedAtOf({ claims: { auth_time: 1_800_000_000 } })).toEqual(
      new Date(1_800_000_000_000),
    );
  });

  test("is null without a numeric auth_time", () => {
    expect(authenticatedAtOf({ claims: {} })).toBeNull();
    expect(
      authenticatedAtOf({ claims: { auth_time: "1800000000" } }),
    ).toBeNull();
  });
});

describe("secondFactorOf", () => {
  test.each([
    { acr: "urn:clavix:acr:mfa" },
    { acr: "phr" },
    { amr: ["pwd", "mfa"] },
    { amr: ["hwk", "user"] },
  ])("counts %o", (claims) => {
    expect(secondFactorOf({ claims })).toBe(true);
  });

  test.each([
    {},
    { acr: "urn:clavix:acr:1fa" },
    { amr: ["pwd"] },
    { amr: ["otp"] },
    { amr: ["hwk"] },
    { amr: "mfa" },
  ])("does not count %o", (claims) => {
    expect(secondFactorOf({ claims })).toBe(false);
  });
});
