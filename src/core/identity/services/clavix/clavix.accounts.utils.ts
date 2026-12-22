import type { ClavixTenantUser } from "@softistx/alxia-clavix/machine";

const NAME_MAX = 200;

// What a new account is made of.
export type NewAccount = { email: string; name: string; locale: "en" | "fr" };

// The account a provider user starts as: their name (else given and family
// names, else the address before the @) and French or English.
export function newAccountOf(user: ClavixTenantUser): NewAccount {
  const name =
    user.name?.trim() ||
    [user.givenName, user.familyName].filter(Boolean).join(" ").trim() ||
    user.email.split("@")[0] ||
    user.email;
  return {
    email: user.email,
    name: name.slice(0, NAME_MAX).trim(),
    locale: user.locale?.toLowerCase().startsWith("fr") ? "fr" : "en",
  };
}

// Whether two addresses are one, compared as janus stores them.
export const sameAddress = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();
