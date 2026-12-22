import type { ClavixPrincipal } from "@softistx/alxia-clavix";
import type { Principal } from "../../identity.port";
import type { Accounts } from "../janus/janus.accounts";
import { janusDirectory } from "../janus/janus.directory";
import { localeOf } from "../janus/janus.shared";
import { clavixAccounts } from "./clavix.accounts";
import { newAccountOf } from "./clavix.accounts.utils";
import { clavixAddresses } from "./clavix.address";
import type { ClavixLinks } from "./clavix.links";
import { personOf } from "./clavix.principal";
import type { ClavixProfiles } from "./clavix.profiles";

export type ViewerPorts = {
  accounts: Accounts;
  links: ClavixLinks;
  profiles: ClavixProfiles;
};

// A person the API refuses with a reason they are told.
export type Refused = { refused: "account-conflict" };

// Who a verified access token is in this API, or null: a machine token, a
// person the provider does not know or has disabled, a refused link and a
// deactivated account are all nobody. A link alone proves nothing about the
// account, so the account is read on every request.
export function clavixViewer({ accounts, links, profiles }: ViewerPorts) {
  const directory = janusDirectory(accounts);
  const accountFor = clavixAccounts({
    links,
    machine: {
      user: async (by) => {
        if (!("id" in by)) return null;
        await profiles.forget(by.id);
        return profiles.user(by.id);
      },
    },
    directory,
  });
  const follow = clavixAddresses(directory);
  const accountOfId = async (id: string) =>
    (await accounts.user.findMany([id]))[0];

  return async (
    token: ClavixPrincipal,
  ): Promise<Principal | Refused | null> => {
    const person = personOf(token);
    if (person === null) return null;
    const profile = await profiles.user(person.subject);
    if (profile === null || !profile.active) return null;
    const resolved = await accountFor(person);
    if ("refused" in resolved) {
      return resolved.refused === "address-conflict"
        ? { refused: "account-conflict" }
        : null;
    }
    let account = await accountOfId(resolved.accountId);
    if (!account?.active) return null;
    const refresh = async () => {
      await profiles.forget(person.subject);
      return profiles.user(person.subject);
    };
    if (await follow(account, profile, refresh)) {
      account = (await accountOfId(account.id)) ?? account;
    }

    const named = newAccountOf(profile);
    return {
      accountId: account.id,
      email: profile.email,
      name: named.name,
      locale: profile.locale === null ? localeOf(account) : named.locale,
      emailVerified: profile.emailVerified,
      secondFactor: person.secondFactor,
      authenticatedAt: person.authenticatedAt,
      // The provider holds the session, and there is no API key here.
      sessionId: null,
      sessionExpiresAt: null,
      apiKeyId: null,
    };
  };
}
