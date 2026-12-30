import { alxia, defineMiddleware } from "@softistx/alxia";
import type { GraphQLContext } from "@softistx/alxia-graphql";
import type { MediaBucket } from "@softistx/alxia-media";
import { lazyScope } from "@softistx/alxia-tenancy";
import { GraphQLError } from "graphql";
import { access } from "../config/access";
import { env } from "../config/env";
import { tenancy } from "../config/tenancy";
import type { Auditor } from "../core/audit";
import type { ClientAccess } from "../core/clients";
import {
  type AccountPictures,
  CLAVIX_WEBHOOK_PATH,
  type Identity,
  type Principal,
} from "../core/identity";
import type { MemberWiring } from "../core/members";
import type { Notify } from "../core/notify";
import type { PlatformOperators } from "../core/platform";
import type { Translations } from "../core/translations/translations.load";
import { i18n } from "../i18n";
import type { TokenStore } from "../modules/client-apps/public";
import type {
  ExtractionQueue,
  RenditionsQueue,
  ScansQueue,
} from "../modules/files/public";
import type { LinkGate } from "../modules/links/public";
import type { NoticeCentre } from "../modules/notifications/public";
import type { TeamsWiring } from "../modules/teams/public";
import { clientAccessOf } from "./client-caller";
import { clientIp } from "./client-ip";
import type { Limits } from "./rate-limits";
import { refusalError, refusalHeaders } from "./refusal";

// Paths that answer without knowing who asks: the probes, and the provider's
// webhook, which checks its own signature. A credential sent to them is not
// read, so the provider or a store being down does not fail them.
const anonymousPaths = new Set(["/health", "/ready", CLAVIX_WEBHOOK_PATH]);
// Nothing under /public reads a session, a client credential or a cookie: a
// scoped token is all a request there has (plan §3.7).
const isAnonymous = (path: string) =>
  anonymousPaths.has(path) || path.startsWith("/public/");

// The base: what every resolver reads, decorated or derived here: `env` and
// `requestId`, the request's language (`language`, `t`: src/i18n), the
// `identity` port, the per-address `limits`, the workspaces' `tenancy` and
// `access` catalogue, the request's `viewer` (a Principal or null), its `client`
// (a client app's access or null) and its `guard`.
export function createBase(identity: Identity, limits: Limits) {
  // `requestId` names the request in logs and audit trails. alxia exposes none,
  // so the base makes one: always generated here, never read from
  // `X-Request-Id`, which any client could forge. It is echoed as the
  // `X-Request-Id` response header, so a user can quote it.
  const requestIdOf = defineMiddleware(({ set }, next) => {
    const requestId: string = crypto.randomUUID();
    set.headers.set("x-request-id", requestId);
    return next({ requestId });
  });

  // The client address (`ip`) is the connection's, or, behind the proxies of
  // TRUSTED_PROXIES, the one they appended to X-Forwarded-For. When
  // API_PROXY_SECRET is set, only a request that carries it (the UI's server)
  // gets the forwarded address honoured (`clientIp`). `requireProxySecret` is
  // not wired: no path is BFF-only (docs/development.md, "The proxy secret").
  const base = env.TRUSTED_PROXIES
    ? alxia({
        ip: clientIp({
          trusted: env.TRUSTED_PROXIES,
          secret: env.API_PROXY_SECRET,
        }),
      })
    : alxia();
  // The viewer: who the request is from, or null for one with no credential. A
  // refused credential is 401 and a provider or store that cannot answer is 503
  // (`identity.errors.unavailable`): neither is ever an anonymous request.
  const viewerOf = defineMiddleware(async ({ request, set }, next) => {
    let viewer: Principal | null = null;
    // A client app (a machine token) is never a viewer: it has its own access.
    let client: ClientAccess | null = null;
    try {
      if (!isAnonymous(new URL(request.url).pathname)) {
        const caller = await identity.client(request);
        if (caller) {
          client = await clientAccessOf(request, caller, { limits, tenancy });
        } else viewer = await identity.authenticate(request);
      }
    } catch (error) {
      if (!(error instanceof GraphQLError)) throw error;
      for (const [name, value] of refusalHeaders(error)) {
        set.headers.set(name, value);
      }
      throw refusalError(error);
    }
    return next({ viewer, client });
  });
  // The guards' input (src/core/access): the viewer as `{ id }`, the catalogue and the request's
  // workspace scope, resolved on first use and kept for the request.
  return base
    .decorate({ env, identity, limits, tenancy, access })
    .use(requestIdOf)
    .use(i18n)
    .use(viewerOf)
    .use(({ request, viewer }, next) => {
      const member = viewer ? { id: viewer.accountId } : null;
      return next({
        guard: {
          viewer: member,
          access,
          scope: lazyScope(tenancy, request, member),
        },
      });
    });
}

export type Base = ReturnType<typeof createBase>;

// What src/app.ts's `context` option adds to every request: the files' bucket
// (`undefined` when none is configured), which `addFile` reads an upload's type
// and size from.
// The `renditions` queue (`undefined` without Redis) takes the job of each
// upload that has previews.
// The server's AI provider, as the UI names it to a workspace's managers.
export interface AiInfo {
  provider: "anthropic" | "ollama";
  model: string;
}

export interface Extras {
  // Set by the mutation marker (src/http/mutation-marker.ts).
  mutating?: boolean;
  media: MediaBucket | undefined;
  renditions: RenditionsQueue | undefined;
  // The same for the text of each readable file.
  extraction: ExtractionQueue | undefined;
  // The `scans` queue (`undefined` without a scanner or Redis).
  scans: ScansQueue | undefined;
  // The AI provider (`undefined` when none is configured).
  ai: AiInfo | undefined;
  // What the app hands down to the kernel (src/config/wiring.ts): who is told
  // of a member joining or leaving, the audit log's port, and the translations
  // `boot` loaded (`undefined` until then).
  members: MemberWiring;
  teams: TeamsWiring;
  audit: Auditor;
  // Who is told of a share, a role change or a storage threshold
  // (src/core/notify): the notifier of src/modules/notifications.
  notify: Notify;
  // The viewer's notices, preferences and push subscriptions.
  notices: NoticeCentre;
  translations: Translations | undefined;
  // The limits and grants of the share links' visitors.
  links: LinkGate;
  // The scoped tokens of client apps.
  tokens: TokenStore;
  // The platform's operators and their log (src/config/operators.ts).
  operators: PlatformOperators;
  pictures: AccountPictures;
}

// A resolver's context: graxia's and the base's, plus `Extras`. The generated
// `Resolvers` takes it (codegen.ts: `contextType`).
export type Context = Readonly<GraphQLContext<Base, Extras>>;
