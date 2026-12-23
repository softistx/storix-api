import { defineCodes } from "@softistx/alxia-i18n";
import { fail } from "@/i18n/fail";

// The public surface a consumer's page calls with a scoped token (plan §3.12).
export const publicSurface = defineCodes("public", [
  // 400: /public/graphql runs the persisted operations only, named by `id`: an
  // ad-hoc query or an id it does not know is refused.
  "persisted-only",
  // 415: the token does not accept files of this type.
  "unsupported-type",
  // 409: the file would pass the token's file or byte limit.
  "limit-reached",
]);

export const persistedOnly = () =>
  fail("public.errors.persisted-only", { status: 400 });
export const unsupportedType = () =>
  fail("public.errors.unsupported-type", { status: 415 });
export const limitReached = () =>
  fail("public.errors.limit-reached", { status: 409 });
