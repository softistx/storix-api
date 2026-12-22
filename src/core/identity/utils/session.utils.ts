import type { Context } from "@/http/context";
import { unauthenticated } from "@/i18n/fail";
import type { Principal } from "../identity.port";

// The signed-in person, or the 401 of an anonymous request.
export function requireSession(ctx: Context): Principal {
  if (!ctx.viewer) throw unauthenticated();
  return ctx.viewer;
}
