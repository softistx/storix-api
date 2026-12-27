import type { ClientCaller } from "@/core/clients";

// The identity port (plan §3.11): the only thing the rest of the API knows of
// who is signed in. The shared identity provider answers who a request is
// (`services/identity.clavix.ts`); janus still keeps the account directory and
// the invitations (`services/identity.janus.ts`). No type here names janus, and a refusal
// leaves the port already worded as the API's own error (a GraphQLError with
// an `identity.errors.*` or `auth.errors.*` code).

export type Locale = "en" | "fr";

// How long a proof of identity (`auth_time`) stays "fresh" for the sensitive
// operations.
export const FRESH_FOR_MS = 10 * 60 * 1000;

// Who a request is from. `accountId` is the opaque string every other module
// stores.
export interface Principal {
  accountId: string;
  // Who the provider signed in: `subject` is only unique within `issuer`.
  issuer: string;
  subject: string;
  email: string;
  name: string;
  locale: Locale;
  emailVerified: boolean;
  // The sign-in used a second factor.
  secondFactor: boolean;
  // When the person last proved who they are.
  authenticatedAt: Date | null;
}

// An account as the rest of the API may read it.
export interface Account {
  accountId: string;
  email: string;
  name: string;
  locale: Locale;
  emailVerified: boolean;
}

// What the application decides about invitations (src/core/invitations): who
// may do what in a scope (a workspace id) and what a scope is called. `C` is
// the request's context. A thrown GraphQLError (a step-up) is answered as it
// is; `false` is 404 `invitations.errors.not-found`.
export type InvitationAction = "issue" | "resend" | "revoke" | "list";

export interface InvitationHooks<C> {
  authorize(
    action: InvitationAction,
    subject: {
      scope: string;
      input?: { email: string; role: string };
      invitation?: { email: string; role: string };
    },
    ctx: C,
  ): boolean | Promise<boolean>;
  describeScope(scope: string, ctx: C): Promise<{ name: string } | null>;
}

// An invitation a signed-in person accepted.
export interface AcceptedInvitation {
  id: string;
  scope: string;
  email: string;
  name: string;
  role: string;
}

// The resolvers of the invitation fields, opaque to the rest of the API: the
// module hands each field's arguments and the request's context to them.
export type InvitationResolverMap = Record<
  string,
  Record<string, (...args: unknown[]) => unknown>
>;

export interface Identity {
  // The principal of a request, or null for a request with no credential. A
  // credential that is refused rejects 401 `auth.errors.unauthenticated`, never
  // null; a provider or a store that cannot answer rejects 503.
  authenticate(request: Request): Promise<Principal | null>;
  // The machine client behind a request, or null when a person or nobody is.
  // It rejects as `authenticate` does.
  client(request: Request): Promise<ClientCaller | null>;

  accounts: {
    // The accounts of these ids, those found only (a DataLoader source).
    byIds(ids: readonly string[]): Promise<Account[]>;
    byEmail(email: string): Promise<Account | null>;
    // Whether the account exists and can still sign in: `byIds` and `byEmail`
    // answer deactivated ones too.
    isActive(accountId: string): Promise<boolean>;
  };

  // Refuses (403 `auth.errors.step-up-required`) a principal who proved who
  // they are more than `maxAgeMs` ago.
  assertFresh(principal: Principal, maxAgeMs?: number): void;

  // For the secrets of other modules (link passwords, token hashes).
  hasher: {
    hash(plain: string): Promise<string>;
    verify(plain: string, hash: string): Promise<boolean>;
  };

  // The resolvers of the invitation fields (`invitations`, `issueInvitation`,
  // `resendInvitation`, `revokeInvitation`, `invitationPreview`;
  // their SDL is `invitationTypeDefs`) over `hooks`.
  invitations: {
    resolvers<C extends { viewer: Principal | null }>(
      hooks: InvitationHooks<C>,
    ): InvitationResolverMap;
    // Accepts for the signed-in person whose verified address is the invited one
    // (else 403), and joins them; a failed join leaves it pending. The account
    // that claimed it and never joined (its request died) may accept it again.
    // `assertOpen` refuses a scope nobody can join, before anything is written.
    accept(
      principal: Principal,
      code: string,
      assertOpen: (scope: string) => Promise<void>,
    ): Promise<AcceptedInvitation>;
    // Creates the invitee at the identity provider (no mail; a no-op while it is
    // not configured). One that cannot answer is 503.
    provisionInvitee(email: string): Promise<void>;
    // The addresses of the pending, unlapsed invitations of a scope.
    pendingAddresses(scope: string): Promise<string[]>;
  };

  // Creates the collections, validators and indexes the identity stores keep
  // (a deployment step, `bun run db:sync`; at boot outside production). Says
  // what it changed; a second run sends nothing.
  syncStores(options?: { dryRun?: boolean }): Promise<unknown[]>;

  // Resolves when the mails started in the background have been sent (specs).
  settled(): Promise<void>;
}
