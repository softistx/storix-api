import type { NewAccount } from "../clavix/clavix.accounts.utils";
import type { Accounts } from "./janus.accounts";
import { authCall } from "./janus.errors";

// janus as the account directory of a provider sign-in: the account of an
// address the provider has verified, made without a password when nobody
// holds it. `proveFirst` marks a never-proved address verified and drops the
// password, second factor and sessions set before the proof, so whoever
// registered an address they do not own keeps no way in. Null for a
// deactivated account.
export const janusDirectory =
  (accounts: Accounts) =>
  (account: NewAccount): Promise<string | null> =>
    authCall(async () => {
      const { user } = await accounts.user.findOrCreate(
        account.email,
        () => account,
      );
      if (!user.active) return null;
      await accounts.user.verifyEmail.proveFirst(user);
      return user.id;
    });
