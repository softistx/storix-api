import { expect, it } from "bun:test";
import { assertNotSuspended, isSuspended } from "./workspaces.rules";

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
