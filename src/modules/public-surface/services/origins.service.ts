import { clientsMongo } from "@/core/clients";

export const ORIGIN_TTL_MS = 10_000;
export const ORIGIN_ENTRIES = 500;

// Whether some active app allows a web origin, for the CORS preflight alone.
//
// A preflight carries no token, so it cannot be checked against the binding the
// request will use. The one other choice, answering every origin, would let any
// page send authorized requests here; this answers only origins an admin listed
// on some app. What it tells a stranger is that an origin is listed somewhere,
// never by whom. It grants nothing: the real request is checked against its own
// token (`resolveToken`), so an origin of another app is refused there.
//
// The answer is kept a few seconds, in a bounded cache of this instance: an
// origin just added or removed takes that long to show in preflights.
export function originLookup(now: () => number = Date.now) {
  const cache = new Map<string, { allowed: boolean; until: number }>();
  return async (core: unknown, origin: string): Promise<boolean> => {
    const cached = cache.get(origin);
    if (cached && cached.until > now()) return cached.allowed;
    const binding = await clientsMongo(core).db.clientBindings.findFirst({
      allowedOrigins: origin,
      status: "ACTIVE",
      revokedAt: null,
    });
    const allowed = Boolean(binding);
    cache.delete(origin);
    cache.set(origin, { allowed, until: now() + ORIGIN_TTL_MS });
    const oldest = cache.keys().next().value;
    if (cache.size > ORIGIN_ENTRIES && oldest !== undefined) {
      cache.delete(oldest);
    }
    return allowed;
  };
}
