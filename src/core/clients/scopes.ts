// What a machine client may be given (plan §3.7). `TOKENS_MINT` and
// `USAGES_WRITE` are grantable already and open no operation yet.
export const clientScopes = [
  "FILES_READ",
  "FILES_WRITE",
  "SHARES_WRITE",
  "TOKENS_MINT",
  "USAGES_WRITE",
] as const;

export type ClientScope = (typeof clientScopes)[number];

export const bindingStatuses = ["ACTIVE", "DISABLED", "REVOKED"] as const;

export type BindingStatus = (typeof bindingStatuses)[number];

// The token scope a machine client's access token must carry. A person's token
// never needs it, and it alone never signs a person in.
export const INTEGRATION_SCOPE = "storix:integration";

// How many clients a workspace may have bound at once.
export const MAX_BINDINGS = 20;
