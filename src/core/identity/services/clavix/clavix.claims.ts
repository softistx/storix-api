// The verified claims of a token, read as sent: nothing about their shapes is
// taken on trust.
type Claims = { claims: Readonly<Record<string, unknown>> };

// The `acr` values that show a second factor: multi-factor, and the
// phishing-resistant one.
const SECOND_FACTOR_ACR: readonly unknown[] = ["urn:clavix:acr:mfa", "phr"];

// When the person last proved who they are at the provider: the token's
// `auth_time` (seconds). Null when the token has none, which a step-up check
// reads as never fresh.
export function authenticatedAtOf({ claims }: Claims): Date | null {
  const { auth_time: authTime } = claims;
  if (typeof authTime !== "number" || !Number.isFinite(authTime)) return null;
  return new Date(authTime * 1000);
}

// Whether the sign-in behind the token proved a second factor: its `acr`, or
// its `amr` (RFC 8176) with `mfa`, or with a hardware key and a verified user.
// A one-time code alone is one factor.
export function secondFactorOf({ claims }: Claims): boolean {
  const { acr, amr } = claims;
  if (SECOND_FACTOR_ACR.includes(acr)) return true;
  if (!Array.isArray(amr)) return false;
  return amr.includes("mfa") || (amr.includes("hwk") && amr.includes("user"));
}
