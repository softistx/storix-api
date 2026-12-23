import { describe, expect, test } from "bun:test";
import { defaultExpiry, expiryProblem, statusOf } from "./links.rules";

const now = new Date("2030-01-01T00:00:00Z");
const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000);

describe("link rules", () => {
  test("the default expiry is seven days, or the maximum when shorter", () => {
    expect(defaultExpiry(now, 365)).toEqual(inDays(7));
    expect(defaultExpiry(now, 3)).toEqual(inDays(3));
  });

  test("an expiry must be ahead and within the maximum", () => {
    expect(expiryProblem(now, now, 30)).toBe("past");
    expect(expiryProblem(inDays(-1), now, 30)).toBe("past");
    expect(expiryProblem(inDays(30), now, 30)).toBeNull();
    expect(expiryProblem(inDays(31), now, 30)).toBe("too-far");
  });

  test("revoked wins over expired", () => {
    const expiresAt = inDays(-1);
    expect(statusOf({ revokedAt: now, expiresAt }, now)).toBe("REVOKED");
    expect(statusOf({ revokedAt: null, expiresAt }, now)).toBe("EXPIRED");
    expect(statusOf({ revokedAt: null, expiresAt: inDays(1) }, now)).toBe(
      "ACTIVE",
    );
  });
});
