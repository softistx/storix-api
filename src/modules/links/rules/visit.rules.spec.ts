import { describe, expect, test } from "bun:test";
import {
  exhausted,
  GRANT_IDLE_MS,
  GRANT_MAX_MS,
  grantEnd,
  grantTtl,
  useIsStale,
} from "./visit.rules";

const now = new Date("2026-05-01T10:00:00Z");
const at = (ms: number) => new Date(now.getTime() + ms);

describe("visit rules", () => {
  test("a grant ends after 12 hours, or with the link", () => {
    expect(grantEnd(now, at(GRANT_MAX_MS * 2))).toBe(
      now.getTime() + GRANT_MAX_MS,
    );
    expect(grantEnd(now, at(1000))).toBe(now.getTime() + 1000);
  });

  test("each use gives 30 minutes, never past the end", () => {
    expect(grantTtl(now, now.getTime() + GRANT_MAX_MS)).toBe(GRANT_IDLE_MS);
    expect(grantTtl(now, now.getTime() + 1000)).toBe(1000);
    expect(grantTtl(now, now.getTime())).toBe(0);
  });

  test("a link is exhausted at its cap, never without one", () => {
    expect(exhausted({ maxDownloads: 2, downloads: 2 })).toBe(true);
    expect(exhausted({ maxDownloads: 2, downloads: 1 })).toBe(false);
    expect(exhausted({ maxDownloads: null, downloads: 99 })).toBe(false);
  });

  test("the last use is written once a minute", () => {
    expect(useIsStale(null, now)).toBe(true);
    expect(useIsStale(at(-30_000), now)).toBe(false);
    expect(useIsStale(at(-60_000), now)).toBe(true);
  });
});
