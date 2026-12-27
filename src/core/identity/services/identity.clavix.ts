import { alxia } from "@softistx/alxia";
import type { ClavixPrincipal, ClavixResource } from "@softistx/alxia-clavix";
import type { Clock } from "@softistx/janus";
import type { ClientCaller } from "@/core/clients";
import { fail, unauthenticated } from "@/i18n/fail";
import { challenged } from "../identity.errors";
import type { Identity, Principal } from "../identity.port";
import {
  clavixViewer,
  type Refused,
  type ViewerPorts,
} from "./clavix/clavix.viewer";
import { authCall, unavailable } from "./janus/janus.errors";
import { accountOf } from "./janus/janus.shared";
import { assertFresh } from "./janus/janus.step-up";

// The part of the port the provider of identity answers. Sign-in, sign-up,
// passwords, sessions and second factors are its own pages.
export type ProviderIdentity = Pick<
  Identity,
  "authenticate" | "client" | "accounts" | "assertFresh" | "settled"
>;

// What a verified token is: a person, a machine client, or a refusal.
type Answer = Principal | ClientCaller | Refused;

export type ClavixIdentityOptions = ViewerPorts & {
  // The API as a resource server (src/config/clavix.ts), which verifies the
  // token and its DPoP proof before `viewerOf` is asked.
  resource: (
    viewerOf: (token: ClavixPrincipal) => Promise<Answer | null>,
  ) => ClavixResource<Answer>;
  clock: Clock;
};

export function createClavixIdentity(
  options: ClavixIdentityOptions,
): ProviderIdentity {
  const { accounts, clock } = options;
  const resource = options.resource(clavixViewer(options));
  const found = new WeakMap<Request, Answer>();
  const asked = new WeakMap<
    Request,
    Promise<Principal | ClientCaller | null>
  >();
  // The guard is a middleware and a DPoP proof is verified only there, so the
  // request is run through it. The body is never read.
  const guard = alxia()
    .use(resource.viewer)
    .all("/*", ({ request, viewer, reply }) => {
      if (viewer) found.set(request, viewer);
      return reply(200, null);
    });

  async function read(request: Request) {
    const { status, headers } = await guard.fetch(request);
    if (status >= 500) throw unavailable();
    // A credential the guard refused is never a guest. A missing scope is its
    // own answer: signing in again would not help.
    if (status === 403) {
      const missing = fail("identity.errors.scope-missing", { status });
      throw challenged(missing, headers);
    }
    if (status >= 400) throw challenged(unauthenticated(), headers);
    const answer = found.get(request) ?? null;
    if (answer && "refused" in answer) throw refusalOf(answer);
    return answer;
  }

  function refusalOf({ refused }: Refused) {
    if (refused === "account-conflict") {
      return fail("identity.errors.account-conflict", { status: 403 });
    }
    const challenge = `DPoP error="insufficient_scope", scope="${options.apiScope}"`;
    return challenged(
      fail("identity.errors.scope-missing", { status: 403 }),
      new Headers({ "www-authenticate": challenge }),
    );
  }

  // A proof is used once, so a request is read once.
  function verified(request: Request) {
    const answer = asked.get(request) ?? read(request);
    asked.set(request, answer);
    return answer;
  }

  return {
    // A machine client is nobody here: it is answered by `client`.
    async authenticate(request) {
      const answer = await verified(request);
      if (answer && "kind" in answer) throw unauthenticated();
      return answer;
    },

    async client(request) {
      const answer = await verified(request);
      return answer && "kind" in answer ? answer : null;
    },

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

    settled: async () => undefined,
  };
}

// Without the CLAVIX_* settings (development, specs; production refuses to
// start) nobody can be verified: a guest stays a guest, and a request that
// presents a credential is 503.
export const unconfiguredAuthenticate = async (
  request: Request,
): Promise<null> => {
  if (request.headers.has("authorization")) throw unavailable();
  return null;
};
