import type { ClavixTenantUser } from "@softistx/alxia-clavix/machine";
import { scryptHasher, systemClock } from "@softistx/janus";
import {
  createMongoAdapter,
  createMongoApiKeys,
  createMongoInvitations,
  syncMongoAdapter,
} from "@softistx/janus-mongo";
import { defineMongo, openMongo } from "@softistx/mongo";
import { connection } from "../../../../config/db";
import { clavixLinks } from "../../clavix-links.model";
import { createAccounts } from "../janus/janus.accounts";
import { janusDirectory } from "../janus/janus.directory";
import { clavixAccounts } from "./clavix.accounts";
import { clavixLinksMongo } from "./clavix.links";

// The resolution over a database of its own: real janus accounts and links, a
// fake machine API holding the users the spec puts in it.
export async function clavixAccountsHarness() {
  const database = `identity_spec_${crypto.randomUUID()}`;
  const db = connection.client.db(database);
  const core = await openMongo(
    defineMongo({
      client: connection.client,
      database,
      collections: { clavixLinks },
    }),
  );
  await core.sync();
  await syncMongoAdapter(db);
  const accounts = createAccounts({
    store: createMongoAdapter(db),
    apiKeys: createMongoApiKeys(db),
    clock: systemClock,
    hasher: scryptHasher({ cost: 10 }),
    totpKeys: [
      { id: "spec", key: "c3RvcmF4LXNwZWMtdG90cC1rZXktMzItYnl0ZXMhISE" },
    ],
    events: async () => undefined,
    invitations: {
      store: createMongoInvitations(db),
      onAccepted: async () => undefined,
    },
  });
  const users = new Map<string, ClavixTenantUser>();
  const links = clavixLinksMongo(core);
  const directory = janusDirectory(accounts);
  // The users the machine API cannot answer for.
  const down = new Set<string>();

  return {
    accounts,
    links,
    users,
    directory,
    down,
    resolve: clavixAccounts({
      links,
      machine: {
        user: async (by) => {
          if (!("id" in by)) return null;
          if (down.has(by.id)) throw new Error("the users API is down");
          return users.get(by.id) ?? null;
        },
      },
      directory,
      log: () => undefined,
    }),
    // A user of the provider, verified and active unless said otherwise.
    person(
      id: string,
      user: Partial<ClavixTenantUser> & { email: string },
    ): void {
      users.set(id, {
        id,
        name: "Ada",
        emailVerified: true,
        active: true,
        createdAt: new Date(),
        givenName: null,
        familyName: null,
        locale: null,
        picture: null,
        ...user,
      });
    },
    // An account from before the provider: a password, never verified.
    async account(email: string): Promise<string> {
      const user = await accounts.user.create({
        email,
        name: "Ada",
        password: "correct horse battery staple",
      });
      return user.id;
    },
    counts: async () => ({
      accounts: await db.collection("users").countDocuments(),
      links: await db.collection("clavixLinks").countDocuments(),
    }),
  };
}
