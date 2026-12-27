import { expect, it } from "bun:test";
import {
  assertNotSuspended,
  checkedChanges,
  isSuspended,
} from "./workspaces.rules";

it("reads a suspension date as suspended", () => {
  expect(isSuspended({ suspendedAt: new Date() })).toBe(true);
  expect(isSuspended({ suspendedAt: null })).toBe(false);
});

it("refuses a write in a suspended workspace with 403", () => {
  expect(() => assertNotSuspended({ suspendedAt: null })).not.toThrow();
  expect(() => assertNotSuspended({ suspendedAt: new Date() })).toThrow(
    expect.objectContaining({
      extensions: expect.objectContaining({
        code: "workspaces.errors.suspended",
        http: expect.objectContaining({ status: 403 }),
      }),
    }),
  );
});

const KEY = "0b0f4f0e-9c57-4d0e-8a57-1d9d9d6b2f10";
const ICON = "classic/solid/briefcase";
const refusal = (code: string) =>
  expect.objectContaining({ extensions: expect.objectContaining({ code }) });

it("writes only what was given, and a logo and an icon replace each other", () => {
  expect(checkedChanges({})).toEqual({});
  expect(checkedChanges({ name: "  Acme " })).toEqual({ name: "Acme" });
  expect(checkedChanges({ logoKey: KEY })).toEqual({
    logoKey: KEY,
    iconName: null,
  });
  expect(checkedChanges({ iconName: ICON })).toEqual({
    iconName: ICON,
    logoKey: null,
  });
  expect(checkedChanges({ logoKey: null })).toEqual({ logoKey: null });
  expect(checkedChanges({ iconName: null })).toEqual({ iconName: null });
  expect(checkedChanges({ logoKey: null, iconName: ICON })).toEqual({
    logoKey: null,
    iconName: ICON,
  });
});

it("refuses a null or blank name, both pictures, a bad icon and a bad key", () => {
  const invalid = refusal("validation.errors.invalid-input");
  for (const name of [null, "   "]) {
    expect(() => checkedChanges({ name })).toThrow(invalid);
  }
  expect(() => checkedChanges({ logoKey: KEY, iconName: ICON })).toThrow(
    refusal("workspaces.errors.logo-and-icon"),
  );
  for (const iconName of [
    "",
    "briefcase",
    "a/b/C",
    "a/b/c/d",
    `a/b/${"c".repeat(100)}`,
  ]) {
    expect(() => checkedChanges({ iconName })).toThrow(invalid);
  }
  for (const logoKey of ["", "nope", "../x"]) {
    expect(() => checkedChanges({ logoKey })).toThrow(
      refusal("workspaces.errors.logo-not-found"),
    );
  }
});
