import type { ModuleCoreHandle } from "@softistx/alxia-modules";
import { ConflictError } from "@softistx/mongo";
import type { core } from "../../../../config/db";

// The module's handle on the core database: its own collection only.
export type IdentityMongo = ModuleCoreHandle<"identity", typeof core>;

export type ClavixLinkKey = { issuer: string; subject: string };

export interface ClavixLinks {
  // The linked account id, or null.
  find(key: ClavixLinkKey): Promise<string | null>;
  // The subjects of the issuer linked to the account.
  subjectsOf(issuer: string, accountId: string): Promise<string[]>;
  // The same for many accounts, one query: each account's subjects, the newest
  // link first. An account with none is absent.
  subjectsOfAccounts(
    issuer: string,
    accountIds: readonly string[],
  ): Promise<Map<string, string[]>>;
  // The account each subject of the issuer is linked to, one query.
  accountsOfSubjects(
    issuer: string,
    subjects: readonly string[],
  ): Promise<Map<string, string>>;
  // The subject linked to the account by its address, or null.
  addressSubjectOf(issuer: string, accountId: string): Promise<string | null>;
  // Takes back a link made by address. Any other link stays.
  remove(key: ClavixLinkKey): Promise<void>;
  // Links the person to the account unless they are linked already. Answers
  // the account id the link holds: a link is never re-pointed. Null when the
  // link is by address and another person took the account that way first.
  add(
    key: ClavixLinkKey,
    accountId: string,
    via?: "address",
  ): Promise<string | null>;
}

// `core` is the core database (a plain record to the compiler).
export function clavixLinksMongo(core: unknown): ClavixLinks {
  const links = (core as IdentityMongo).db.clavixLinks;
  const find = async ({ issuer, subject }: ClavixLinkKey) =>
    (await links.findFirst({ issuer, subject }))?.accountId ?? null;

  return {
    find,
    subjectsOf: async (issuer, accountId) =>
      (await links.findMany({ filter: { issuer, accountId } })).map(
        (link) => link.subject,
      ),
    async subjectsOfAccounts(issuer, accountIds) {
      const found = new Map<string, string[]>();
      if (accountIds.length === 0) return found;
      const rows = await links.findMany({
        filter: { issuer, accountId: { $in: [...accountIds] } },
        sort: { createdAt: -1 },
      });
      for (const { accountId, subject } of rows) {
        const subjects = found.get(accountId);
        if (subjects) subjects.push(subject);
        else found.set(accountId, [subject]);
      }
      return found;
    },
    async accountsOfSubjects(issuer, subjects) {
      if (subjects.length === 0) return new Map();
      const rows = await links.findMany({
        filter: { issuer, subject: { $in: [...subjects] } },
      });
      return new Map(rows.map((row) => [row.subject, row.accountId]));
    },
    addressSubjectOf: async (issuer, accountId) =>
      (await links.findFirst({ issuer, accountId, via: "address" }))?.subject ??
      null,
    async remove({ issuer, subject }) {
      await links.deleteMany({ issuer, subject, via: "address" });
    },
    async add({ issuer, subject }, accountId, via) {
      try {
        await links.create({
          issuer,
          subject,
          accountId,
          ...(via ? { via } : {}),
        });
        return accountId;
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error;
        const winner = await find({ issuer, subject });
        if (winner === null && !via) throw error;
        return winner;
      }
    },
  };
}
