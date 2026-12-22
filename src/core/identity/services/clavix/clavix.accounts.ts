import type { ClavixMachine } from "@softistx/alxia-clavix/machine";
import { type NewAccount, newAccountOf } from "./clavix.accounts.utils";
import type { ClavixLinkKey, ClavixLinks } from "./clavix.links";

export type ClavixAccountPorts = {
  links: ClavixLinks;
  // The provider's machine API, of the issuer the tokens come from.
  machine: Pick<ClavixMachine, "user">;
  // The account of an address the provider has verified, made when nobody
  // holds it; null when that account is deactivated.
  directory: (account: NewAccount) => Promise<string | null>;
};

export type ResolvedAccount =
  | { accountId: string }
  | { refused: "unknown-user" | "inactive" | "unverified-email" };

// Which account a signed-in person is: their link, else the provider's user,
// matched or created by its verified address and then linked. An unverified
// address matches nothing and creates nothing. Parallel first requests end on
// one account and one link: the directory and the links each keep one winner.
export function clavixAccounts({
  links,
  machine,
  directory,
}: ClavixAccountPorts) {
  return async ({
    issuer,
    subject,
  }: ClavixLinkKey): Promise<ResolvedAccount> => {
    const key = { issuer, subject };
    const linked = await links.find(key);
    if (linked !== null) return { accountId: linked };

    const user = await machine.user({ id: subject });
    if (user === null) return { refused: "unknown-user" };
    if (!user.active) return { refused: "inactive" };
    if (!user.emailVerified) return { refused: "unverified-email" };

    const accountId = await directory(newAccountOf(user));
    if (accountId === null) return { refused: "inactive" };
    return { accountId: await links.add(key, accountId) };
  };
}
