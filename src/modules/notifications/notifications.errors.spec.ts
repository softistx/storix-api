import { describe, expect, test } from "bun:test";
import { NotifyError } from "@softistx/notify";
import { notifications, refusalOf } from "./notifications.errors";

describe("the notifications codes", () => {
  test("live under their own prefix", () => {
    expect([...notifications]).toEqual([
      "notifications.errors.push-unavailable",
      "notifications.errors.invalid-subscription",
    ]);
  });

  test("the package's refusals are this API's codes", () => {
    expect(
      refusalOf(new NotifyError("push-unavailable")) as object,
    ).toMatchObject({
      extensions: {
        code: "notifications.errors.push-unavailable",
        http: { status: 503 },
      },
    });
    expect(
      refusalOf(new NotifyError("invalid-subscription")) as object,
    ).toMatchObject({
      extensions: {
        code: "notifications.errors.invalid-subscription",
        http: { status: 400 },
        field: "endpoint",
      },
    });
  });

  test("anything else is passed on", () => {
    const other = new Error("down");
    expect(refusalOf(other)).toBe(other);
  });
});
