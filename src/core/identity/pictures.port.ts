import type { ClavixTenantUser } from "@softistx/alxia-clavix/machine";

// The people of the accounts as the identity provider shows them, for their
// pictures only. The picture's address stays on the server: the API says a
// version of it and serves the image itself (src/core/pictures).
export interface AccountPictures {
  // The provider's issuer: the only origin a picture is fetched from.
  issuer: string;
  // What fetches the image; specs inject one.
  fetch?: typeof fetch;
  // In the ids' order: the provider's person behind each account who has a
  // picture, null when none has or the account is gone, an Error when the
  // provider could not be asked.
  users(
    accountIds: readonly string[],
  ): Promise<(ClavixTenantUser | null | Error)[]>;
  // In the keys' order: the account each person of the provider is linked to.
  accountIdsOf(
    keys: readonly { issuer: string; subject: string }[],
  ): Promise<(string | null)[]>;
  // The provider's people linked to the account.
  keysOf(accountId: string): Promise<{ issuer: string; subject: string }[]>;
}
