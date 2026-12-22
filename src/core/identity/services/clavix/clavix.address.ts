import type { AccountDirectory } from "../janus/janus.directory";
import { sameAddress } from "./clavix.accounts.utils";
import { PROFILE_TTL_SECONDS } from "./clavix.profiles";

type Profile = { email: string; emailVerified: boolean };

// Keeps an account's address at the one the provider has verified for the
// person signed in, which mails and invitations use. `refresh` reads the
// provider past any cache before a move: a stale profile must not move the
// account back. An address another account holds is left alone, told once per
// account. A move the directory refuses (the address is held, or changes are
// throttled) never fails the sign-in, and is not tried again for the account
// and that address while a profile lives; a StoreFailure does fail it, as a
// 503. Answers whether the account moved.
export function clavixAddresses(
  directory: AccountDirectory,
  log: (message: string) => void = (message) => console.warn(message),
  now: () => number = Date.now,
) {
  const told = new Set<string>();
  // The moves that failed, by account and wanted address, until when.
  const failed = new Map<string, number>();
  const keyOf = (accountId: string, email: string) =>
    `${accountId}\n${email.toLowerCase()}`;
  const remember = (accountId: string, email: string) => {
    for (const [key, until] of failed) {
      if (until <= now()) failed.delete(key);
    }
    failed.set(keyOf(accountId, email), now() + PROFILE_TTL_SECONDS * 1000);
    return false;
  };
  const differs = (account: { email: string }, profile: Profile) =>
    profile.emailVerified && !sameAddress(account.email, profile.email);

  return async (
    account: { id: string; email: string },
    profile: Profile,
    refresh: () => Promise<Profile | null>,
  ): Promise<boolean> => {
    if (!differs(account, profile)) return false;
    const until = failed.get(keyOf(account.id, profile.email)) ?? 0;
    if (until > now()) return false;
    const fresh = await refresh().catch(() => null);
    if (fresh === null) return remember(account.id, profile.email);
    if (!differs(account, fresh)) return false;

    const holder = await directory.find(fresh.email);
    if (holder !== null && holder.id !== account.id) {
      if (!told.has(account.id)) {
        told.add(account.id);
        log(
          `identity: account ${account.id} keeps its address, the new one is held by another account`,
        );
      }
      return remember(account.id, fresh.email);
    }
    const moved = await directory.move(account.id, fresh.email);
    return moved || remember(account.id, fresh.email);
  };
}
