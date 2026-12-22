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
