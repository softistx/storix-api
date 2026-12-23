import { timingSafeEqual } from "node:crypto";
import { hashToken } from "./token.utils";

// What a grant remembers of the password it was given for: a change or a
// removal of the password changes the stamp, which ends the grant.
export const stampOf = (passwordHash: string | null): string =>
  hashToken(passwordHash ?? "");

// Compares two hashes in a time that does not depend on where they differ.
export function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
