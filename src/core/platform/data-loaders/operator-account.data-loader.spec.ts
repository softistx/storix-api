import { describe, expect, test } from "bun:test";
import type { Context } from "@/http/context";
import { operatorAccountId } from "./operator-account.data-loader";

const ctxWith = (accountIdsOf: unknown) =>
  ({ pictures: { accountIdsOf } }) as unknown as Context;

const key = (subject: string) => ({ issuer: "https://id.test", subject });

describe("operatorAccountId", () => {
  test("reads the links of a list in one call", async () => {
    let calls = 0;
    const ctx = ctxWith(async (keys: { subject: string }[]) => {
      calls++;
      return keys.map(({ subject }) => `acc-${subject}`);
    });
    const ids = await Promise.all(
      ["a", "b"].map((subject) => operatorAccountId(key(subject), ctx)),
    );
    expect(ids).toEqual(["acc-a", "acc-b"]);
    expect(calls).toBe(1);
  });

  test("is null when the links cannot be read", async () => {
    const ctx = ctxWith(async () => {
      throw new Error("down");
    });
    expect(await operatorAccountId(key("a"), ctx)).toBeNull();
  });
});
