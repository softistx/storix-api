import { describe, expect, test } from "bun:test";
import { within } from "./deadline.utils";

describe("within", () => {
  test("answers in time, or refuses", async () => {
    expect(await within(Promise.resolve(1), 50)).toBe(1);
    await expect(within(new Promise(() => {}), 5)).rejects.toThrow("timed out");
  });
});
