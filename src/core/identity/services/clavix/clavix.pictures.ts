import type { Identity } from "../../identity.port";
import type { AccountPictures } from "../../pictures.port";
import { mapUntilFailure } from "../../utils/pictures.utils";
import type { ClavixLinks } from "./clavix.links";
import type { ClavixProfiles } from "./clavix.profiles";

// The provider's users are read one by one: this many at a time.
const READS_AT_ONCE = 8;

export type ClavixPicturesPorts = {
  issuer: string;
  accounts: Pick<Identity["accounts"], "byIds">;
  links: Pick<ClavixLinks, "subjectsOfAccounts" | "accountsOfSubjects">;
  // The cached profile reads of the sign-ins: a list of people costs the
  // provider one read a person per PROFILE_TTL_SECONDS at most.
  profiles: Pick<ClavixProfiles, "user">;
};

// One query for the accounts, one for their links, then the profiles.
export function clavixPictures({
  issuer,
  accounts,
  links,
  profiles,
}: ClavixPicturesPorts): AccountPictures {
  // The first linked person who has a picture, the newest link first.
  async function pictured(subjects: readonly string[]) {
    for (const subject of subjects) {
      const user = await profiles.user(subject);
      if (user?.picture) return user;
    }
    return null;
  }

  return {
    issuer,
    async users(accountIds) {
      const found = await accounts.byIds(accountIds);
      const subjects = await links.subjectsOfAccounts(
        issuer,
        found.map((account) => account.accountId),
      );
      return mapUntilFailure(accountIds, READS_AT_ONCE, (accountId) =>
        pictured(subjects.get(accountId) ?? []),
      );
    },
    async accountIdsOf(keys) {
      const ours = keys.filter((key) => key.issuer === issuer);
      const found = await links.accountsOfSubjects(
        issuer,
        ours.map((key) => key.subject),
      );
      return keys.map((key) =>
        key.issuer === issuer ? (found.get(key.subject) ?? null) : null,
      );
    },
    async keysOf(accountId) {
      const subjects = await links.subjectsOfAccounts(issuer, [accountId]);
      return (subjects.get(accountId) ?? []).map((subject) => ({
        issuer,
        subject,
      }));
    },
  };
}

// Without the provider's settings nobody has a picture.
export const noPictures: AccountPictures = {
  issuer: "https://unconfigured.invalid",
  users: async (accountIds) => accountIds.map(() => null),
  accountIdsOf: async (keys) => keys.map(() => null),
  keysOf: async () => [],
};
