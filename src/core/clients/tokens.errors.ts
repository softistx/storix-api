import { defineCodes } from "@softistx/alxia-i18n";
import { fail } from "@/i18n/fail";

// Scoped tokens (plan §3.7): each refusal of a presented token has its own
// code, for the public surface.
export const scopedTokens = defineCodes("tokens", [
  // 401: unknown, expired or ended.
  "invalid",
  // 403 (400 when minting): not an origin of this token or of its app.
  "origin",
  // 403: the token's mode does not allow this.
  "mode",
  // 403: the target is not inside the token's folder, or the folder is gone.
  "outside-folder",
  // 403: the app is disabled or revoked, or may no longer mint tokens.
  "client-inactive",
  // 503: the token store does not answer.
  "unavailable",
]);

export const tokenInvalid = () =>
  fail("tokens.errors.invalid", { status: 401 });
export const tokenWrongOrigin = () =>
  fail("tokens.errors.origin", { status: 403 });
export const originNotAllowed = () =>
  fail("tokens.errors.origin", { status: 400, field: "origin" });
export const tokenWrongMode = () => fail("tokens.errors.mode", { status: 403 });
export const tokenOutsideFolder = () =>
  fail("tokens.errors.outside-folder", { status: 403 });
export const tokenClientInactive = () =>
  fail("tokens.errors.client-inactive", { status: 403 });
export const tokensUnavailable = () =>
  fail("tokens.errors.unavailable", { status: 503 });
