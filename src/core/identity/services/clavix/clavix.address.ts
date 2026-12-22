import type { AccountDirectory } from "../janus/janus.directory";
import { sameAddress } from "./clavix.accounts.utils";

type Profile = { email: string; emailVerified: boolean };

// Keeps an account's address at the one the provider has verified for the
// person signed in, which mails and invitations use. `refresh` reads the
// provider past any cache before a move: a stale profile must not move the
// account back. An address another account holds is left alone, told once per
// account. A move that cannot be made never fails the sign-in. Answers whether
// the account moved.
export function clavixAddresses(
  directory: AccountDirectory,
  log: (message: string) => void = (message) => console.warn(message),
) {
  const told = new Set<string>();
  const differs = (account: { email: string }, profile: Profile) =>
    profile.emailVerified && !sameAddress(account.email, profile.email);

  return async (
    account: { id: string; email: string },
    profile: Profile,
    refresh: () => Promise<Profile | null>,
  ): Promise<boolean> => {
    if (!differs(account, profile)) return false;
    const fresh = await refresh().catch(() => null);
    if (fresh === null || !differs(account, fresh)) return false;

    const holder = await directory.find(fresh.email);
    if (holder !== null && holder.id !== account.id) {
      if (!told.has(account.id)) {
        told.add(account.id);
        log(
          `identity: account ${account.id} keeps its address, the new one is held by another account`,
        );
      }
      return false;
    }
    return directory.move(account.id, fresh.email);
  };
}
