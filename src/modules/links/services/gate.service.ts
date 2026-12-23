import type { RedisClient } from "bun";
import { linkUnavailable } from "../links.errors";
import { LINK_LOCK_MS } from "../rules";
import { bindLinkLimits, failClosed } from "../utils";
import { createLinkGrants, type LinkGrants } from "./grants.service";

// The limits of the anonymous side of a link (plan §3.8): resolving, 60 a
// minute per address; passwords, 5 in 10 minutes per address and link, and 50
// an hour per link, past which the link locks for 15 minutes. Closed: without
// Redis nothing is allowed.
// An attempt that may be checked, given back with `forgive` when the password
// was right; or the seconds to wait.
export type Attempt =
  | { allowed: true; forgive: () => Promise<void> }
  | { allowed: false; retryAfter: number };

export interface LinkLimits {
  // Seconds to wait before this address resolves another link, 0 when it may.
  resolve(ip: string): Promise<number>;
  // Seconds this address cannot try the link's password, 0 when it can.
  lockedFor(linkId: string, ip: string): Promise<number>;
  // Counts one password attempt, before the password is verified.
  attempt(linkId: string, ip: string): Promise<Attempt>;
  // Counts one upload to a drop link: 0, or the seconds to wait.
  dropUpload(linkId: string, ip: string): Promise<number>;
}

const seconds = (ms: number) => Math.max(1, Math.ceil(ms / 1000));

export function createLinkLimits(client: RedisClient | undefined): LinkLimits {
  if (!client) {
    const closed = async (): Promise<never> => {
      throw linkUnavailable();
    };
    return {
      resolve: closed,
      lockedFor: closed,
      attempt: closed,
      dropUpload: closed,
    };
  }
  const { resolves, uploads, pairs, totals, locks } = bindLinkLimits(client);
  const lockedFor = (linkId: string, ip: string) =>
    failClosed(async () => {
      const until = await locks.get(linkId);
      if (until) return seconds(Number(until) - Date.now());
      const pair = await pairs.peek({ linkId, ip });
      return pair.allowed ? 0 : seconds(pair.resetAfter);
    });
  return {
    resolve: (ip) =>
      failClosed(async () => {
        const result = await resolves.consume({ ip });
        return result.allowed ? 0 : seconds(result.retryAfter);
      }),
    lockedFor,
    dropUpload: (linkId, ip) =>
      failClosed(async () => {
        const result = await uploads.consume({ linkId, ip });
        return result.allowed ? 0 : seconds(result.retryAfter);
      }),
    attempt: async (linkId, ip) => {
      const wait = await lockedFor(linkId, ip);
      if (wait > 0) return { allowed: false, retryAfter: wait };
      return failClosed(async (): Promise<Attempt> => {
        const pair = await pairs.reserve({ linkId, ip });
        if (!pair.allowed) {
          return { allowed: false, retryAfter: seconds(pair.resetAfter) };
        }
        const total = await totals.reserve({ linkId });
        if (!total.allowed) {
          const until = String(Date.now() + LINK_LOCK_MS);
          await locks.set(linkId, until, { ttlMs: LINK_LOCK_MS });
          await totals.reset({ linkId });
          await pairs.release({ linkId, ip }, { period: pair.period });
          return { allowed: false, retryAfter: seconds(LINK_LOCK_MS) };
        }
        const forgive = () =>
          failClosed(async () => {
            await pairs.release({ linkId, ip }, { period: pair.period });
            await totals.release({ linkId }, { period: total.period });
          });
        return { allowed: true, forgive };
      });
    },
  };
}

// What the anonymous side of the links counts and keeps in Redis.
export type LinkGate = LinkLimits & LinkGrants;

export const createLinkGate = (client: RedisClient | undefined): LinkGate => ({
  ...createLinkLimits(client),
  ...createLinkGrants(client),
});
