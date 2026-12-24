// The pure rules of a share link (plan §3.8): its expiry and its status.

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_LINK_DAYS = 7;

export type LinkStatus = "ACTIVE" | "EXPIRED" | "REVOKED";

// The expiry of a link made without one: seven days, or the workspace's
// maximum when it is shorter.
export const defaultExpiry = (now: Date, maxDays: number): Date =>
  new Date(now.getTime() + Math.min(DEFAULT_LINK_DAYS, maxDays) * DAY_MS);

// Why an asked expiry is refused: it is not ahead of us (`past`), or further
// than the workspace allows (`too-far`).
export function expiryProblem(
  expiresAt: Date,
  now: Date,
  maxDays: number,
): "past" | "too-far" | null {
  if (expiresAt.getTime() <= now.getTime()) return "past";
  if (expiresAt.getTime() > now.getTime() + maxDays * DAY_MS) return "too-far";
  return null;
}

// Revocation is final, so it wins over expiry.
export function statusOf(
  link: { revokedAt: Date | null; expiresAt: Date },
  now: Date,
): LinkStatus {
  if (link.revokedAt) return "REVOKED";
  return link.expiresAt.getTime() <= now.getTime() ? "EXPIRED" : "ACTIVE";
}

// The links `statusOf` gives a status, as a filter on the stored fields.
export function statusClause(status: LinkStatus, now: Date) {
  if (status === "REVOKED") return { revokedAt: { $ne: null } };
  return {
    revokedAt: null,
    expiresAt: status === "EXPIRED" ? { $lte: now } : { $gt: now },
  };
}
