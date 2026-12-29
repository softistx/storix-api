import { describe, expect, test } from "bun:test";
import { mapUntilFailure } from "./pictures.utils";

describe("mapUntilFailure", () => {
  test("keeps the items' order and reads no more than asked at once", async () => {
    let running = 0;
    let most = 0;
    const results = await mapUntilFailure([3, 1, 2, 0], 2, async (ms) => {
      most = Math.max(most, ++running);
      await Bun.sleep(ms);
      running--;
      return ms * 10;
    });
    expect(results).toEqual([30, 10, 20, 0]);
    expect(most).toBe(2);
  });

  test("after a failure nothing more is read", async () => {
    const read: number[] = [];
    const down = new Error("down");
    const results = await mapUntilFailure([1, 2, 3], 1, async (item) => {
      read.push(item);
      if (item === 2) throw down;
      return item;
    });
    expect(results).toEqual([1, down, down]);
    expect(read).toEqual([1, 2]);
  });
});
