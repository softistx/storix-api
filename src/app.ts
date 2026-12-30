import { alxia, health } from "@softistx/alxia";
import { graphql, type ServerContext } from "@softistx/alxia-graphql";
import type { MediaBucket } from "@softistx/alxia-media";
import type { Mailer } from "@softistx/mail";
import { serverAi } from "./config/ai";
import {
  identity as serverIdentity,
  pictures as serverPictures,
  webhooks as serverWebhooks,
} from "./config/auth";
import { closeDatabases, mongoAnswers } from "./config/db";
import { type NoticeOptions, noticesOf } from "./config/notices";
import { operatorsOf } from "./config/operators";
import {
  appRedis,
  closeQueues,
  limits as serverLimits,
  linkGate as serverLinkGate,
  tokenStore as serverTokenStore,
} from "./config/redis";
import { scanningOf, serverScanner } from "./config/scan";
import {
  bucket as serverBucket,
  uploadLimit as serverUploadLimit,
} from "./config/storage";
import {
  auditor as serverAuditor,
  members as serverMembers,
  teams as serverTeams,
} from "./config/wiring";
import type { Auditor } from "./core/audit";
import {
  type AccountPictures,
  type ClavixWebhooks,
  clavixWebhookRoute,
  type Identity,
} from "./core/identity";
import type { MemberWiring } from "./core/members";
import type { Notify } from "./core/notify";
import { accountPictureRoute } from "./core/pictures";
import type { PlatformOperators } from "./core/platform";
import {
  type FileReader,
  type Scanning,
  storageRoutes,
  type UploadLimit,
} from "./core/storage";
import type { Translations } from "./core/translations/translations.load";
import type { AiInfo } from "./http/context";
import { type Base, createBase } from "./http/context";
import { clientHeader } from "./http/csrf";
import { graphqlPlugins } from "./http/graphql-plugins";
import type { Limits } from "./http/rate-limits";
import { schema } from "./http/schema";
import type { TokenStore } from "./modules/client-apps/public";
import {
  type ExtractionQueue,
  fileReader,
  type RenditionsQueue,
  type ScansQueue,
} from "./modules/files/public";
import { type LinkGate, linkMediaRoutes } from "./modules/links/public";
import { Notifier } from "./modules/notifications/public";
import {
  publicCors,
  publicGraphqlRoute,
  publicMediaRoutes,
} from "./modules/public-surface/public";
import type { TeamsWiring } from "./modules/teams/public";

// The largest body /graphql reads.
export const BODY_LIMIT = 100 * 1024;

// The probes (GET /health, GET /ready), POST and GET /graphql, and /media
// (src/core/storage), /link-media (src/modules/links), behind the base's middlewares. /graphql refuses a request
// without `x-storix-client` (src/http/csrf.ts), which Apollo Sandbox is given.
// /ready answers 503 while MongoDB does not (a ping).
export function createApp(
  options: {
    schema?: typeof schema;
    // Whether MongoDB answers (GET /ready); injected by specs.
    mongo?: () => Promise<boolean>;
    // The identity the app runs; specs inject one over an in-memory mailer.
    identity?: Identity;
    // The per-address limits; specs inject ones over their own Redis.
    limits?: Limits;
    // The files' bucket (`undefined`: /media answers 503) and the upload
    // limit; specs inject ones over their own SeaweedFS and Redis.
    // `fileReader` decides who may read a `files` key (default: the `files`
    // module's, a node of the caller's tree holds it).
    media?: {
      bucket: MediaBucket | undefined;
      limit?: UploadLimit;
      fileReader?: FileReader;
      // Scans every upload (without `media`: the server's scanner).
      scanner?: Scanning["scanner"] | undefined;
    };
    // The `renditions` queue `addFile` adds to (`undefined`: a file has no
    // previews and is `READY` at once); specs inject one over their own Redis.
    renditions?: RenditionsQueue | undefined;
    // The `extraction` queue (`undefined`: no text is read from a file).
    extraction?: ExtractionQueue | undefined;
    // The `scans` queue of the files stored before their verdict.
    scans?: ScansQueue | undefined;
    // The AI provider a workspace may turn on (`undefined`: no AI).
    ai?: AiInfo | undefined;
    // What the app hands down to the kernel (src/config/wiring.ts): the member
    // listeners and the audit port, which specs may replace, and the
    // translations `boot` loaded (without them `errorCatalogue` fails).
    members?: MemberWiring;
    teams?: TeamsWiring;
    audit?: Auditor;
    translations?: Translations;
    // The mailer the notification mails leave through (default: the
    // server's, over the mails queue) and the notifier itself, which specs
    // may replace.
    mailer?: Mailer;
    notify?: Notify;
    // The platform's operators (default: the server's, over the core
    // database); specs inject ones over a database of their own.
    operators?: PlatformOperators;
    // Web Push (default: none; the server passes `serverPush`'s).
    push?: NoticeOptions["push"];
    // The identity provider's webhooks (POST /webhooks/clavix; default: the
    // server's). Without the provider's settings there is no route.
    webhooks?: ClavixWebhooks;
    // The accounts' pictures at the identity provider (default: the
    // server's); specs inject their own.
    pictures?: AccountPictures;
    // The share links' limits and grants; specs inject one over their Redis.
    links?: LinkGate;
    // The scoped tokens' store; specs inject one over their Redis.
    tokens?: TokenStore;
  } = {},
) {
  const bucket = options.media ? options.media.bucket : serverBucket;
  const renditions =
    "renditions" in options ? options.renditions : appRedis?.queues.renditions;
  const extraction =
    "extraction" in options ? options.extraction : appRedis?.queues.extraction;
  const ai = "ai" in options ? options.ai : serverAi();
  const scanner = options.media ? options.media.scanner : serverScanner();
  const scans =
    "scans" in options ? options.scans : scanner && appRedis?.queues.scans;
  const scanning = scanningOf(scanner, options.audit ?? serverAuditor);
  const identity = options.identity ?? serverIdentity;
  const pictures = options.pictures ?? serverPictures;
  const notices = noticesOf(identity, options);
  const notify =
    options.notify ??
    new Notifier({ centre: notices, accounts: identity.accounts });
  const operators = options.operators ?? operatorsOf(identity, options);
  const links = options.links ?? serverLinkGate;
  const members = options.members ?? serverMembers;
  const tokens = options.tokens ?? serverTokenStore;
  const uploadLimit = options.media?.limit ?? serverUploadLimit;
  const publicOptions = {
    bucket,
    renditions,
    extraction,
    databaseOf: members.databaseOf,
    tokens,
    auditor: options.audit ?? serverAuditor,
    notify,
  };
  return (
    createBase(identity, options.limits ?? serverLimits)
      .plugin(probes(options.mongo ?? mongoAnswers))
      // A body past 100 KiB is refused (413) before it is read: a query is a few
      // kilobytes (alxia's production guide, "Cap the body").
      .bodyLimit(BODY_LIMIT)
      // Before every route, so that each answer under /public carries its CORS
      // headers, the refusals too.
      .use(publicCors())
      .plugin(providerWebhooks(options.webhooks ?? serverWebhooks))
      .plugin((app) =>
        graphql(app, {
          schema: options.schema ?? schema,
          context: (_: { serverContext: ServerContext<Base["~context"]> }) => ({
            media: bucket,
            renditions,
            extraction,
            scans,
            ai,
            members,
            teams: options.teams ?? serverTeams,
            audit: options.audit ?? serverAuditor,
            notify,
            notices,
            translations: options.translations,
            operators,
            pictures,
            links,
            tokens,
          }),
          plugins: graphqlPlugins,
          ide: "apollo-sandbox",
          sandbox: { initialHeaders: { [clientHeader]: "apollo-sandbox" } },
        }),
      )
      // A person's picture, after the auth middleware and before /media's kinds
      // (`accounts` is none of them).
      .plugin(accountPictureRoute({ pictures, operators }))
      // /media after the auth middleware: the kinds read the viewer and the
      // guard it adds, and every object lives under the workspace's prefix.
      .plugin(
        storageRoutes({
          bucket,
          limit: uploadLimit,
          fileReader: options.media?.fileReader ?? fileReader,
          scanning,
        }),
      )
      // The same files, read by a share link's grant and nothing else.
      .plugin(
        linkMediaRoutes({
          bucket,
          databaseOf: members.databaseOf,
          gate: links,
          scanning,
        }),
      )
      // The surface a consumer's page calls with a scoped token.
      .plugin(publicGraphqlRoute(publicOptions))
      .plugin(publicMediaRoutes({ ...publicOptions, uploadLimit, scanning }))
      .onStop(async () => {
        await closeDatabases();
        await closeQueues();
      })
  );
}

// The signature is checked before the body is read as anything.
function providerWebhooks(webhooks: ClavixWebhooks | undefined) {
  return webhooks ? clavixWebhookRoute(webhooks) : alxia();
}

// /health and /ready: Mongo answers a ping within a second.
function probes(mongo: () => Promise<boolean>) {
  return health({
    checks: {
      mongo,
    },
  });
}

export type App = ReturnType<typeof createApp>;
