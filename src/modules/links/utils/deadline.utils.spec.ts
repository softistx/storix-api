import { describe, expect, test } from "bun:test";
import { failClosed, within } from "./deadline.utils";

describe("deadline utils", () => {
  test("answers in time, or refuses", async () => {
    expect(await within(Promise.resolve(1), 50)).toBe(1);
    await expect(within(new Promise(() => {}), 5)).rejects.toThrow("timed out");
  });

  test("a store that errs or is late is a refusal", async () => {
    const down = () => Promise.reject(new Error("no"));
    const slow = () => new Promise<never>(() => {});
    for (const work of [down, slow]) {
      await expect(failClosed(work, 5)).rejects.toMatchObject({
        extensions: { code: "links.errors.unavailable" },
      });
    }
  });
});
