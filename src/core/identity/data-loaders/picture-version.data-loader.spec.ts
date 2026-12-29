import { describe, expect, test } from "bun:test";
import { pictureVersionOf } from "@softistx/alxia-clavix/picture";
import type { Context } from "@/http/context";
import { pictureVersionOfAccount } from "./picture-version.data-loader";

type Users = (ids: readonly string[]) => Promise<unknown[]>;

const ctxWith = (users: Users, viewer: object | null = {}) =>
  ({ viewer, pictures: { users } }) as unknown as Context;

describe("pictureVersionOfAccount", () => {
  test("asks once for the distinct accounts of a request", async () => {
    const asked: (readonly string[])[] = [];
    const ctx = ctxWith(async (ids) => {
      asked.push(ids);
      return ids.map((id) => ({ picture: `https://id.test/${id}` }));
    });
    const versions = await Promise.all(
      ["a", "b", "a"].map((id) => pictureVersionOfAccount(id, ctx)),
    );
    expect(versions).toEqual([
      pictureVersionOf("https://id.test/a"),
      pictureVersionOf("https://id.test/b"),
      pictureVersionOf("https://id.test/a"),
    ]);
    expect(asked).toEqual([["a", "b"]]);
  });

  test("is null without a picture, on an error and on a failure", async () => {
    const some = ctxWith(async () => [null, new Error("down")]);
    expect(
      await Promise.all([
        pictureVersionOfAccount("gone", some),
        pictureVersionOfAccount("down", some),
      ]),
    ).toEqual([null, null]);
    const down = ctxWith(async () => {
      throw new Error("down");
    });
    expect(await pictureVersionOfAccount("a", down)).toBeNull();
  });

  test("is null, and asks nothing, without a signed-in account", async () => {
    let asked = 0;
    const ctx = ctxWith(async () => {
      asked++;
      return [];
    }, null);
    expect(await pictureVersionOfAccount("a", ctx)).toBeNull();
    expect(asked).toBe(0);
  });
});
