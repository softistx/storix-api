import { describe, expect, test } from "bun:test";
import type { Context } from "@/http/context";
import type { MemberDoc } from "../services";
import { accountOf, accountsOf, nameOf } from "./accounts.utils";

const member = { accountId: "a" } as unknown as MemberDoc;
const ctxOf = (byIds: (ids: string[]) => Promise<unknown[]>) =>
  ({ identity: { accounts: { byIds } } }) as unknown as Context;

describe("member accounts", () => {
  test("accountsOf keys one lookup's accounts by their id", async () => {
    const asked: string[][] = [];
    const ctx = ctxOf(async (ids) => {
      asked.push(ids);
      return [{ accountId: "a", name: "Ada" }];
    });
    const found = await accountsOf(ctx, [member]);
    expect(asked).toEqual([["a"]]);
    expect(found.get("a")?.name).toBe("Ada");
    expect(await nameOf(ctx, member)).toBe("Ada");
  });

  test("an account that cannot be read is no account, not a failure", async () => {
    const ctx = ctxOf(async () => {
      throw new Error("down");
    });
    expect(await accountOf(ctx, member)).toBeUndefined();
    expect(await nameOf(ctx, member)).toBeNull();
  });
});
