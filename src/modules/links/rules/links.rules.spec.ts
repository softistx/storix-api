import { describe, expect, test } from "bun:test";
import {
  defaultExpiry,
  expiryProblem,
  type LinkStatus,
  statusClause,
  statusOf,
} from "./links.rules";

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

  test("a status clause keeps exactly the links statusOf gives that status", () => {
    const links = [now, null].flatMap((revokedAt) =>
      [inDays(-1), now, inDays(1)].map((expiresAt) => ({
        revokedAt,
        expiresAt,
      })),
    );
    const statuses: LinkStatus[] = ["ACTIVE", "EXPIRED", "REVOKED"];
    for (const status of statuses) {
      const clause = statusClause(status, now) as {
        revokedAt: null | { $ne: null };
        expiresAt?: { $lte?: Date; $gt?: Date };
      };
      const kept = links.filter((link) => {
        const revoked = clause.revokedAt !== null;
        if (revoked !== (link.revokedAt !== null)) return false;
        const { $lte, $gt } = clause.expiresAt ?? {};
        return (
          (!$lte || link.expiresAt <= $lte) && (!$gt || link.expiresAt > $gt)
        );
      });
      expect(kept).toEqual(links.filter((l) => statusOf(l, now) === status));
    }
  });
});
