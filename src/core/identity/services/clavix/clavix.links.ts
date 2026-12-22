import type { ModuleCoreHandle } from "@softistx/alxia-modules";
import { ConflictError } from "@softistx/mongo";
import type { core } from "../../../../config/db";

// The module's handle on the core database: its own collection only.
export type IdentityMongo = ModuleCoreHandle<"identity", typeof core>;

export type ClavixLinkKey = { issuer: string; subject: string };

export interface ClavixLinks {
  // The linked account id, or null.
  find(key: ClavixLinkKey): Promise<string | null>;
  // Links the person to the account unless they are linked already. Answers
  // the account id the link holds: a link is never re-pointed.
  add(key: ClavixLinkKey, accountId: string): Promise<string>;
}

// `core` is the core database (a plain record to the compiler).
export function clavixLinksMongo(core: unknown): ClavixLinks {
  const links = (core as IdentityMongo).db.clavixLinks;
  const find = async ({ issuer, subject }: ClavixLinkKey) =>
    (await links.findFirst({ issuer, subject }))?.accountId ?? null;

  return {
    find,
    async add({ issuer, subject }, accountId) {
      try {
        await links.create({ issuer, subject, accountId });
        return accountId;
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error;
        const winner = await find({ issuer, subject });
        if (winner === null) throw error;
        return winner;
      }
    },
  };
}
