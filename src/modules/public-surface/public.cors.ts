import { defineMiddleware } from "@softistx/alxia";
import { cors } from "@softistx/alxia-cors";
import type { Context } from "@/http/context";
import { originLookup } from "./services/origins.service";

// What a consumer's page may send and read. Ranges need the headers below to be
// exposed.
export const ALLOWED_METHODS = ["GET", "HEAD", "POST", "PUT"];
export const ALLOWED_HEADERS = ["authorization", "content-type", "range"];
export const EXPOSED_HEADERS = [
  "accept-ranges",
  "content-range",
  "content-length",
  "content-type",
  "content-disposition",
  "etag",
  "retry-after",
];
const PREFLIGHT_MAX_AGE = 600;

// CORS of /public: the request's own origin when an app allows it, never `*`,
// never credentials, and nothing for any other. Every answer passes here, so an
// error reaches the page with its code.
export function publicCors() {
  const allows = originLookup();
  return defineMiddleware(async (ctx, next) => {
    const { pathname } = new URL(ctx.request.url);
    if (!pathname.startsWith("/public/")) return next();
    const origin = ctx.request.headers.get("origin");
    // The base decorates `tenancy` before this runs.
    const { core } = (ctx as unknown as Pick<Context, "tenancy">).tenancy;
    const allowed = origin !== null && (await allows(core, origin));
    return cors({
      // `cors` takes a predicate that answers at once, so the lookup is done
      // above.
      origin: () => allowed,
      methods: ALLOWED_METHODS,
      allowedHeaders: ALLOWED_HEADERS,
      exposedHeaders: EXPOSED_HEADERS,
      maxAge: PREFLIGHT_MAX_AGE,
    })(ctx, next);
  });
}
