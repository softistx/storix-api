import {
  type Background,
  background,
  type Clock,
  type MailConfig,
  type PasswordHasher,
  scryptHasher,
  systemClock,
} from "@softistx/janus";
import {
  createMongoAdapter,
  createMongoInvitations,
  syncMongoAdapter,
  syncMongoInvitations,
} from "@softistx/janus-mongo";
import type { Mailer } from "@softistx/mail";
import type { Db } from "mongodb";
import type { Identity } from "../identity.port";
import { invitationAccept } from "./invitations/invitations.accept";
import { pendingAddresses } from "./invitations/invitations.pending";
import { createInvitationResolvers } from "./invitations/invitations.resolvers";
import {
  type Accepted,
  type Accounts,
  createAccounts,
} from "./janus/janus.accounts";
import { authCall } from "./janus/janus.errors";
import { createMail, securityNotices } from "./janus/janus.mail";
import { accountOf } from "./janus/janus.shared";
import { assertFresh } from "./janus/janus.step-up";

export interface IdentityOptions {
  // The database janus keeps its users and invitations in.
  db: Db;
  mailer: Mailer;
  // storix-ui's origin: every link of a mail starts with it.
  uiOrigin: string;
  mailFrom: string;
  // `fixedClock()` in specs: sessions and links expire by it.
  clock?: Clock;
  // scrypt at OWASP's cost by default; a spec passes a cheap one.
  hasher?: PasswordHasher;
  // The keys that seal the TOTP secrets janus still holds (env.TOTP_KEYS):
  // the first seals, every one opens.
  totpKeys?:
    | readonly [{ id: string; key: string }, ...{ id: string; key: string }[]]
    | undefined;
  // janus's mail throttle; a spec that is not about it passes
  // `{ throttle: false }`.
  mail?: MailConfig;
  background?: Background;
  // Adds an account that accepted an invitation to its scope (a workspace).
  // Runs after the invitation is claimed: a throw gives the claim back.
  onAcceptedInvitation: (accepted: Accepted) => Promise<void>;
  // The same for a claim whose join never happened. Adds only an account that
  // never belonged to the scope; false when it did.
  onUnjoinedInvitation: (accepted: Accepted) => Promise<boolean>;
  // Makes sure an invitee exists at the identity provider (src/config/auth.ts
  // passes it while the CLAVIX_* settings are set).
  provisionInvitee?: (email: string) => Promise<void>;
}

// The janus parts one identity is made of, wired once from its options.
function assemble(options: IdentityOptions) {
  const clock = options.clock ?? systemClock;
  const store = createMongoAdapter(options.db);
  const mail = createMail({
    mailer: options.mailer,
    from: { name: "storix", address: options.mailFrom },
    uiOrigin: options.uiOrigin,
    clock,
  });
  const runner = options.background ?? background();
  const notices = securityNotices(mail, () => accounts);
  const hasher = options.hasher ?? scryptHasher();
  const invitationStore = createMongoInvitations(options.db);
  const accounts = createAccounts({
    store,
    clock,
    hasher,
    totpKeys: options.totpKeys,
    events: notices,
    ...(options.mail && { mail: options.mail }),
    invitations: {
      store: invitationStore,
      onAccepted: options.onAcceptedInvitation,
    },
  });
  return { accounts, mail, runner, hasher, clock, invitationStore };
}

// What janus still answers of the identity port: the account directory, the
// invitations and the hasher, not who a request is from. With
// `src/config/auth.ts`, the only place that imports it (`deps:check`).
export function createJanusDirectory(options: IdentityOptions): {
  accounts: Accounts;
  identity: Omit<Identity, "authenticate" | "client">;
} {
  const { accounts, mail, runner, hasher, clock, invitationStore } =
    assemble(options);

  const identity: Omit<Identity, "authenticate" | "client"> = {
    accounts: {
      byIds: (ids) =>
        authCall(async () =>
          (await accounts.user.findMany(ids)).map(accountOf),
        ),
      byEmail: (email) =>
        authCall(async () => {
          const user = await accounts.user.findByEmail(email);
          return user ? accountOf(user) : null;
        }),
      isActive: (accountId) =>
        authCall(async () => {
          const [user] = await accounts.user.findMany([accountId]);
          return user?.active === true;
        }),
    },

    assertFresh: (principal, maxAgeMs) =>
      assertFresh({ clock }, principal, maxAgeMs),

    hasher: {
      hash: (plain) => hasher.hash(plain),
      verify: (plain, hash) => hasher.verify(plain, hash),
    },

    invitations: {
      resolvers: (hooks) =>
        createInvitationResolvers(accounts, mail, options.uiOrigin, hooks),
      accept: invitationAccept({
        accounts,
        store: invitationStore,
        clock,
        onAccepted: options.onAcceptedInvitation,
        onUnjoined: options.onUnjoinedInvitation,
      }),
      provisionInvitee: async (email) => options.provisionInvitee?.(email),
      pendingAddresses: pendingAddresses(invitationStore, clock),
    },

    // The invitations are an opt-in port: not part of syncMongoAdapter.
    syncStores: async (syncOptions = {}) => [
      ...(await syncMongoAdapter(options.db, syncOptions)),
      ...(await syncMongoInvitations(options.db, syncOptions)),
    ],

    settled: () => runner.settled(),
  };
  return { accounts, identity };
}
