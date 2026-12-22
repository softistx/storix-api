import type { ClavixPrincipal } from "@softistx/alxia-clavix";
import { authenticatedAtOf, secondFactorOf } from "./clavix.claims";

// A person as a verified access token names them. The key of an account link
// is (`issuer`, `subject`): `subject` alone is not unique across issuers.
export type ClavixPerson = {
  issuer: string;
  subject: string;
  authenticatedAt: Date | null;
  secondFactor: boolean;
};

// Whether the token is bound to a client key (RFC 9449 `cnf.jkt`). The guard
// proves the possession of a bound token and lets an unbound one through as
// `Bearer`, so the API asks for the binding itself.
export function isKeyBound({
  claims,
}: {
  claims: Readonly<Record<string, unknown>>;
}) {
  const { cnf } = claims;
  if (typeof cnf !== "object" || cnf === null || !("jkt" in cnf)) return false;
  return typeof cnf.jkt === "string" && cnf.jkt !== "";
}

// The person behind the principal; null for a machine token, which names none.
export function personOf(principal: ClavixPrincipal): ClavixPerson | null {
  if (principal.kind !== "user") return null;
  return {
    issuer: principal.issuer,
    subject: principal.subject,
    authenticatedAt: authenticatedAtOf(principal),
    secondFactor: secondFactorOf(principal),
  };
}
