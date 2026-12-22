import { defineCodes } from "@softistx/alxia-i18n";
import type { GraphQLError } from "graphql";

// The account flows (src/core/identity). A refusal says what the client can
// act on, never which of janus's reasons it was: an unknown address, a
// deactivated account and a wrong password are one `invalid-credentials`.
export const identity = defineCodes("identity", [
  "invalid-credentials",
  "email-unverified",
  "token-invalid",
  "second-factor-invalid",
  "second-factor-state",
  "unavailable",
  // 400: the current password of a password change is wrong (not a 401: the
  // caller is signed in).
  "current-password-wrong",
  // 404: no session of the caller's account has this id (another account's,
  // unknown or already ended, all alike).
  "session-not-found",
  // 403: the verified address belongs to an account linked to someone else; an
  // operator has to decide (docs/deployment.md).
  "account-conflict",
  // 403: the access token lacks the API's scope.
  "scope-missing",
]);

// A refusal with the guard's challenge headers, which tell the client what to
// send next (the scope, a DPoP nonce).
export function challenged(error: GraphQLError, from: Headers) {
  const headers: Record<string, string> = {};
  for (const name of ["www-authenticate", "dpop-nonce"]) {
    const value = from.get(name);
    if (value !== null) headers[name] = value;
  }
  const http = error.extensions["http"] as object;
  error.extensions["http"] = { ...http, headers };
  return error;
}
