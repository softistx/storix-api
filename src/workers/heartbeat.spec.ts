import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { startHeartbeat } from "./heartbeat";

let stop = () => {};
afterEach(() => stop());

describe("startHeartbeat", () => {
  test("stamps the time at once, then again after each interval", async () => {
    const stamps: number[] = [];
    stop = startHeartbeat({
      answers: async () => true,
      stamp: async (seconds) => stamps.push(seconds),
      everyMs: 5,
    });
    await Bun.sleep(60);
    expect(stamps.length).toBeGreaterThan(1);
    expect(Math.abs(Date.now() / 1000 - (stamps[0] ?? 0))).toBeLessThan(5);
  });

  test("does not stamp while something the jobs need is gone, and resumes", async () => {
    let up = false;
    let beats = 0;
    const stamps: number[] = [];
    stop = startHeartbeat({
      answers: async () => {
        beats += 1;
        return up;
      },
      stamp: async (seconds) => stamps.push(seconds),
      everyMs: 5,
    });
    await Bun.sleep(40);
    expect(beats).toBeGreaterThan(1);
    expect(stamps).toEqual([]);
    up = true;
    await Bun.sleep(40);
    expect(stamps.length).toBeGreaterThan(0);
  });

  test("a stamp that fails is logged and the next beat still runs", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    let calls = 0;
    stop = startHeartbeat({
      answers: async () => true,
      stamp: async () => {
        calls += 1;
        throw new Error("disk full");
      },
      everyMs: 5,
    });
    await Bun.sleep(40);
    expect(calls).toBeGreaterThan(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test("beats no more once stopped", async () => {
    let calls = 0;
    const end = startHeartbeat({
      answers: async () => true,
      stamp: async () => {
        calls += 1;
      },
      everyMs: 5,
    });
    await Bun.sleep(20);
    end();
    const at = calls;
    await Bun.sleep(30);
    expect(calls).toBeLessThanOrEqual(at + 1);
  });
});
