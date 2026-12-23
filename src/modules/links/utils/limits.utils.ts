import {
  bindQuota,
  bindRateLimit,
  bindRawCache,
  defineQuota,
  defineRateLimit,
  defineRawCache,
} from "@softistx/redis";
import type { RedisClient } from "bun";
import {
  DROP_UPLOADS_PER_HOUR,
  LINK_ATTEMPTS,
  LINK_WINDOW_MS,
  PAIR_ATTEMPTS,
  PAIR_WINDOW_MS,
  RESOLVES_PER_MINUTE,
} from "../rules";

// The counters behind a link's limits, bound to the app's Redis: resolving per
// address, passwords per address and link and per link, and the link's lock.
export function bindLinkLimits(client: RedisClient) {
  return {
    resolves: bindRateLimit(
      client,
      defineRateLimit({
        name: "storix.link-resolve",
        key: (p: { ip: string }) => p.ip,
        limit: RESOLVES_PER_MINUTE,
        per: 60_000,
        burst: RESOLVES_PER_MINUTE,
      }),
    ),
    uploads: bindRateLimit(
      client,
      defineRateLimit({
        name: "storix.link-drop",
        key: (p: { linkId: string; ip: string }) => `${p.linkId}:${p.ip}`,
        limit: DROP_UPLOADS_PER_HOUR,
        per: 60 * 60 * 1000,
        burst: DROP_UPLOADS_PER_HOUR,
      }),
    ),
    pairs: bindQuota(
      client,
      defineQuota({
        name: "storix.link-password",
        key: (p: { linkId: string; ip: string }) => `${p.linkId}:${p.ip}`,
        cap: PAIR_ATTEMPTS,
        window: PAIR_WINDOW_MS,
      }),
    ),
    totals: bindQuota(
      client,
      defineQuota({
        name: "storix.link-password-total",
        key: (p: { linkId: string }) => p.linkId,
        cap: LINK_ATTEMPTS,
        window: LINK_WINDOW_MS,
      }),
    ),
    locks: bindRawCache(client, defineRawCache({ name: "storix.link-lock" })),
  };
}
