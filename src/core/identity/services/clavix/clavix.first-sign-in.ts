import { newAccountOf } from "./clavix.accounts.utils";
import type { ClavixLinkKey, ClavixLinks } from "./clavix.links";
import { type ReassignedPorts, releaseAddress } from "./clavix.reassigned";

export type ClavixAccountPorts = ReassignedPorts & {
  links: ClavixLinks;
  // The provider's machine API (`machine`, of the issuer the tokens come
  // from) is read uncached here: an address match decides who gets an account.
  log?: (message: string) => void;
};

export type ResolvedAccount =
  | { accountId: string }
  | {
      refused:
        | "unknown-user"
        | "inactive"
        | "unverified-email"
        | "address-conflict";
    };

// A person without a link: the provider's user, matched or created by its
// verified address and then linked. An unverified address matches nothing and
// creates nothing, and an account linked to someone else is not given away
// (clavix.reassigned.ts).
export async function firstSignIn(
  {
    links,
    machine,
    directory,
    log = (message) => console.warn(message),
  }: ClavixAccountPorts,
  key: ClavixLinkKey,
): Promise<ResolvedAccount> {
  const conflict = (accountId: string): ResolvedAccount => {
    log(`identity: sign-in refused, account ${accountId} is linked elsewhere`);
    return { refused: "address-conflict" };
  };
  const othersOf = async (accountId: string) =>
    (await links.subjectsOf(key.issuer, accountId)).filter(
      (subject) => subject !== key.subject,
    );

  const user = await machine.user({ id: key.subject });
  if (user === null) return { refused: "unknown-user" };
  if (!user.active) return { refused: "inactive" };
  if (!user.emailVerified) return { refused: "unverified-email" };

  // Before `claim`, which drops the credentials of a never-proved account.
  const holder = await directory.find(user.email);
  if (holder !== null) {
    if (!holder.active) return { refused: "inactive" };
    const others = await othersOf(holder.id);
    const taken = { accountId: holder.id, email: user.email };
    if (
      others.length > 0 &&
      !(await releaseAddress({ machine, directory }, taken, others))
    ) {
      // Linked by another process since the caller looked.
      const linked = await links.find(key);
      return linked === null ? conflict(holder.id) : { accountId: linked };
    }
  }

  const accountId = await directory.claim(newAccountOf(user));
  if (accountId === null) return { refused: "inactive" };
  // The address may have come back to a linked account since it was looked up.
  if ((await othersOf(accountId)).length > 0) return conflict(accountId);
  const winner = await links.add(key, accountId, "address");
  if (winner === null) return conflict(accountId);
  // An operator may have linked another subject meanwhile: theirs stands.
  if (winner === accountId && (await othersOf(accountId)).length > 0) {
    await links.remove(key);
    return conflict(accountId);
  }
  return { accountId: winner };
}
