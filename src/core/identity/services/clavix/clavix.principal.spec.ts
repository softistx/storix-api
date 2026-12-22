import { describe, expect, test } from "bun:test";
import type { ClavixPrincipal } from "@softistx/alxia-clavix";
import { isKeyBound, personOf } from "./clavix.principal";

const principal: ClavixPrincipal = {
  subject: "sub-1",
  tenant: "storix",
  issuer: "https://issuer.storix.test",
  kind: "user",
  clientId: "web",
  scopes: ["storix:api"],
  roles: [],
  claims: { auth_time: 1_800_000_000, amr: ["mfa"] },
};

describe("isKeyBound", () => {
  test("needs a key thumbprint", () => {
    expect(isKeyBound({ claims: { cnf: { jkt: "thumbprint" } } })).toBe(true);
  });

  test.each([
    {},
    { cnf: null },
    { cnf: "jkt" },
    { cnf: {} },
    { cnf: { jkt: "" } },
  ])("refuses %o", (claims) => {
    expect(isKeyBound({ claims })).toBe(false);
  });
});

describe("personOf", () => {
  test("names the person by issuer and subject", () => {
    expect(personOf(principal)).toEqual({
      issuer: "https://issuer.storix.test",
      subject: "sub-1",
      authenticatedAt: new Date(1_800_000_000_000),
      secondFactor: true,
    });
  });

  test("is null for a machine token", () => {
    expect(personOf({ ...principal, kind: "machine" })).toBeNull();
  });
});
