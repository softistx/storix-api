// The pure rules of a visitor's use of a link (plan §3.7, §3.8).

const MINUTE_MS = 60 * 1000;
// A grant ends 30 minutes after its last use, and 12 hours after it was made.
export const GRANT_IDLE_MS = 30 * MINUTE_MS;
export const GRANT_MAX_MS = 12 * 60 * MINUTE_MS;

// The limits of the anonymous side of a link: resolving, 60 a minute per
// address; passwords, 5 in 10 minutes per address and link, and 50
// an hour per link, past which the link locks for 15 minutes.
export const RESOLVES_PER_MINUTE = 60;
export const PAIR_ATTEMPTS = 5;
export const PAIR_WINDOW_MS = 10 * 60 * 1000;
export const LINK_ATTEMPTS = 50;
export const LINK_WINDOW_MS = 60 * 60 * 1000;
export const LINK_LOCK_MS = 15 * 60 * 1000;

// `lastUsedAt` is written at most this often.
export const USED_EVERY_MS = MINUTE_MS;

// The end a grant made now can never pass: 12 hours, or the link's expiry when
// it comes first.
export const grantEnd = (now: Date, expiresAt: Date): number =>
  Math.min(now.getTime() + GRANT_MAX_MS, expiresAt.getTime());

// How long a grant used now stays, never past its end (0 or less: over).
export const grantTtl = (now: Date, end: number): number =>
  Math.min(GRANT_IDLE_MS, end - now.getTime());

export const exhausted = (link: {
  maxDownloads: number | null;
  downloads: number;
}): boolean =>
  link.maxDownloads !== null && link.downloads >= link.maxDownloads;

export const useIsStale = (lastUsedAt: Date | null, now: Date): boolean =>
  !lastUsedAt || now.getTime() - lastUsedAt.getTime() >= USED_EVERY_MS;
