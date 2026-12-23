import { defineCodes } from "@softistx/alxia-i18n";
import type { GraphQLError } from "graphql";

// The signed-in account (src/core/identity).
export const identity = defineCodes("identity", [
  "email-unverified",
  "unavailable",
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
