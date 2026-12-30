import { graphqlClient } from "@softistx/alxia-graphql/testing";
import { fixedClock, scryptHasher } from "@softistx/janus";
import { createMemoryMailer } from "@softistx/mail";
import { createApp } from "@/app";
import { connection } from "@/config/db";
import { clientHeader } from "@/http/csrf";
import type { Limits } from "@/http/rate-limits";
import { unauthenticated } from "@/i18n/fail";
import type { Identity, Principal } from "./identity.port";
import { noPictures } from "./services/clavix/clavix.pictures";
import {
  createJanusDirectory,
  type IdentityOptions,
} from "./services/identity.janus";
import type { Accounts } from "./services/janus/janus.accounts";
import { janusDirectory } from "./services/janus/janus.directory";
import { accountOf } from "./services/janus/janus.shared";

type AppOptions = NonNullable<Parameters<typeof createApp>[0]>;
type Mailer = ReturnType<typeof createMemoryMailer>;
type Clock = ReturnType<typeof fixedClock>;

// The mails of an in-memory mailer, and the invitation codes read out of them.
function mailReaders(mailer: Mailer) {
  // The mails sent so far to an address, newest last.
  const mailsTo = (address: string) =>
    mailer.sent.filter((mail) =>
      [mail.to]
        .flat()
        .some((to) => (typeof to === "string" ? to : to.address) === address),
    );
  // The code of the invitation link in the newest mail to an address.
  const invitationCodeFor = (address: string) => {
    const code = /\/invitations\/accept#([A-Za-z0-9_-]{43})/.exec(
      mailsTo(address).at(-1)?.text ?? "",
    )?.[1];
    if (!code) throw new Error(`no invitation link in a mail to ${address}`);
    return code;
  };
  return { mailsTo, invitationCodeFor };
}

// The spec provider's issuer, and the subject it knows an account by.
export const SPEC_ISSUER = "https://id.spec.test";
export const specSubject = (accountId: string) => `sub-${accountId}`;

// Stands for the identity provider: the specs' own bearer tokens, each one a
// signed-in account and the date it last proved who it is. The provider's real
// adapter has specs of its own (services/identity.clavix.spec.ts).
function specProvider(accounts: Accounts, clock: Clock) {
  const signIns = new Map<string, { accountId: string; at: Date }>();
  const directory = janusDirectory(accounts);

  async function principalOf(accountId: string, at: Date): Promise<Principal> {
    const [user] = await accounts.user.findMany([accountId]);
    if (!user?.active) throw unauthenticated();
    return {
      ...accountOf(user),
      issuer: SPEC_ISSUER,
      subject: specSubject(accountId),
      secondFactor: false,
      authenticatedAt: at,
    };
  }

  const authenticate: Identity["authenticate"] = async (request) => {
    const header = request.headers.get("authorization");
    if (header === null) return null;
    const signIn = signIns.get(header);
    if (!signIn) throw unauthenticated();
    return principalOf(signIn.accountId, signIn.at);
  };

  let sequence = 0;
  const email = () =>
    `person-${++sequence}-${crypto.randomUUID().slice(0, 8)}@storix.test`;

  // A verified account, signed in now.
  async function account(address = email(), name = "Ada") {
    const accountId = await directory.claim({
      email: address,
      name,
      locale: "en",
    });
    if (accountId === null) throw new Error("the account is deactivated");
    const token = `spec-${crypto.randomUUID()}`;
    const headers = { authorization: `Bearer ${token}` };
    signIns.set(headers.authorization, { accountId, at: clock.now() });
    const principal = await principalOf(accountId, clock.now());
    return { email: address, token, headers, principal };
  }

  // The account proves who it is again, as a new sign-in at the provider does.
  function confirm(user: { headers: { authorization: string } }) {
    const signIn = signIns.get(user.headers.authorization);
    if (!signIn) throw new Error("not signed in");
    signIn.at = clock.now();
  }

  async function deactivate(accountId: string) {
    await accounts.user.setActive({ id: accountId }, false);
  }

  return { authenticate, email, account, confirm, deactivate };
}

// An identity over its own database on the spec server, an in-memory mailer, a
// fixed clock and a cheap hasher, and the app that serves it: what the specs
// share. Every call gets a database of its own, so specs never see each
// other's accounts.
export async function harness(
  options: Partial<IdentityOptions> & {
    limits?: Limits;
    media?: AppOptions["media"];
    renditions?: AppOptions["renditions"];
    extraction?: AppOptions["extraction"];
    scans?: AppOptions["scans"];
    ai?: AppOptions["ai"];
    members?: AppOptions["members"];
    teams?: AppOptions["teams"];
    audit?: AppOptions["audit"];
    translations?: AppOptions["translations"];
    links?: AppOptions["links"];
    tokens?: AppOptions["tokens"];
    // The accounts' pictures (default: nobody has one), built over the
    // harness's own identity.
    pictures?: (deps: { identity: Identity }) => AppOptions["pictures"];
    // The platform's operators, built over the harness's own identity.
    operators?: (deps: {
      identity: Identity;
      mailer: Mailer;
      clock: Clock;
    }) => AppOptions["operators"];
    // Who the machine client of a request is (specs of client apps).
    client?: Identity["client"];
  } = {},
) {
  const {
    limits,
    media,
    renditions,
    extraction,
    scans,
    ai,
    members,
    teams,
    audit,
    translations,
    links,
    tokens,
    operators: operatorsOfSpec,
    client: callerOf,
    pictures: picturesOfSpec,
    ...identityOptions
  } = options;
  const mailer = createMemoryMailer();
  // Fixed, but at the real time the harness starts: janus-mongo's invitations
  // carry a TTL index on `expiresAt`, which MongoDB's monitor sweeps by the
  // server's own clock. A date in the past would delete live ones mid-run.
  const clock = fixedClock(new Date());
  const db = connection.client.db(`identity_spec_${crypto.randomUUID()}`);
  const directory = createJanusDirectory({
    db,
    mailer,
    uiOrigin: "https://storix.test",
    mailFrom: "noreply@storix.test",
    clock,
    hasher: scryptHasher({ cost: 10 }),
    mail: { throttle: false },
    onAcceptedInvitation: async () => undefined,
    onUnjoinedInvitation: async () => false,
    ...identityOptions,
  });
  const { authenticate, ...people } = specProvider(directory.accounts, clock);
  const identity: Identity = {
    ...directory.identity,
    authenticate,
    client: callerOf ?? (async () => null),
  };
  if (!options.db) await identity.syncStores();
  const operators = operatorsOfSpec?.({ identity, mailer, clock });
  const app = createApp({
    identity,
    pictures: picturesOfSpec?.({ identity }) ?? noPictures,
    // The notification mails leave through the same memory mailer.
    mailer,
    ...(translations && { translations }),
    ...(limits && { limits }),
    ...(media && { media }),
    ...(renditions && { renditions }),
    ...(extraction && { extraction }),
    ...(scans && { scans }),
    ...(ai && { ai }),
    ...(members && { members }),
    ...(teams && { teams }),
    ...(audit && { audit }),
    ...(links && { links }),
    ...(tokens && { tokens }),
    ...(operators && { operators }),
  });
  const client = graphqlClient(app, { headers: { [clientHeader]: "spec" } });
  const request = (headers: Record<string, string> = {}) =>
    new Request("http://localhost/graphql", { method: "POST", headers });

  return {
    identity,
    mailer,
    clock,
    app,
    client,
    ...mailReaders(mailer),
    ...people,
    request,
  };
}
