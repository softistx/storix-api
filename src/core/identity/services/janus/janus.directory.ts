import { JanusError, StoreFailure } from "@softistx/janus";
import type { NewAccount } from "../clavix/clavix.accounts.utils";
import type { Accounts } from "./janus.accounts";
import { authCall } from "./janus.errors";

// janus as the account directory of a provider sign-in.
export function janusDirectory(accounts: Accounts) {
  return {
    // The account that holds the address, or null.
    find: (email: string) =>
      authCall(async () => {
        const user = await accounts.user.findByEmail(email);
        return user ? { id: user.id, active: user.active } : null;
      }),

    // The account of an address the provider has verified, made without a
    // password when nobody holds it. `proveFirst` marks a never-proved address
    // verified and drops the password, second factor and sessions set before
    // the proof, so whoever registered an address they do not own keeps no way
    // in. Null for a deactivated account.
    claim: (account: NewAccount) =>
      authCall(async () => {
        const { user } = await accounts.user.findOrCreate(
          account.email,
          () => account,
        );
        if (!user.active) return null;
        await accounts.user.verifyEmail.proveFirst(user);
        return user.id;
      }),

    // Moves the account to an address the provider has verified, its password
    // and second factor kept. False when janus refuses (another account holds
    // the address, the account is deactivated, too many changes).
    move: (accountId: string, email: string) =>
      authCall(async () => {
        const [user] = await accounts.user.findMany([accountId]);
        if (!user?.active) return false;
        try {
          const { token } = await accounts.user.changeEmail.send(user, email);
          await accounts.user.changeEmail.confirm(token, { user });
          return true;
        } catch (error) {
          if (error instanceof StoreFailure) throw error;
          if (error instanceof JanusError) return false;
          throw error;
        }
      }),
  };
}

export type AccountDirectory = ReturnType<typeof janusDirectory>;
