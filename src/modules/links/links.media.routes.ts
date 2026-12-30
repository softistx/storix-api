import type { BaseContext, StatusCode } from "@softistx/alxia";
import {
  defineMediaKind,
  type MediaBucket,
  type MediaRefusal,
  mediaRoutes,
} from "@softistx/alxia-media";
import { GraphQLError } from "graphql";
import {
  FILES_MAX_BYTES,
  FILES_SIZES,
  refusalReply,
  type Scanning,
  scanOption,
  workspacePrefix,
} from "@/core/storage";
import type { Context } from "@/http/context";
import { dropClosed, dropLimit, linkNotFound } from "./links.errors";
import { dropUploaded, dropUploadHooks, scannedDrop } from "./links.upload";
import { LINK_GRANT_HEADER } from "./links.visitor.support";
import { grantWorkspace, type LinkGate, mayReadByGrant } from "./services";

type LinkMediaRequires = Pick<Context, "tenancy" | "ip">;

interface Options {
  bucket: MediaBucket | undefined;
  databaseOf: (workspaceId: string) => Promise<unknown>;
  gate: LinkGate;
  scanning?: Scanning | undefined;
}

// What every answer of the mount says, besides `Cache-Control: no-store`: a
// shared file is not indexed and its address is not passed on.
const privacy = {
  "x-robots-tag": "noindex",
  "referrer-policy": "no-referrer",
};

// Every missing object, key or right is the links' one 404.
function refusal(refused: MediaRefusal, ctx: BaseContext) {
  for (const [name, value] of Object.entries(privacy)) {
    ctx.set.headers.set(name, value);
  }
  const code: string = refused.code;
  const drop =
    code === "drop_limit"
      ? dropLimit()
      : code === "drop_closed"
        ? dropClosed()
        : null;
  if (!drop && refused.status !== 404) return refusalReply(refused, ctx);
  const { message, extensions } = drop ?? linkNotFound();
  const { http: _http, ...shown } = extensions;
  return ctx.reply((drop ? 409 : 404) as StatusCode, {
    errors: [{ message, extensions: shown }],
  });
}

// `/link-media/files`: /media's `files`, for the grant in `x-storix-link-grant`
// alone. `GET <key>[/<size>]` reads through a `VIEW` grant, with its ranges and
// headers; `PUT` uploads through a `DROP` grant (links.upload.ts).
export function linkMediaRoutes(options: Options) {
  // The routes name a key's prefix before `authorizeRead` runs, so it comes
  // from the grant itself; `authorizeRead` checks that same grant, and answers
  // when the store is down.
  const prefixOf = async (request: Request) => {
    try {
      const grant = request.headers.get(LINK_GRANT_HEADER);
      return (await grantWorkspace(options.gate, grant)) ?? "none";
    } catch (error) {
      if (!(error instanceof GraphQLError)) throw error;
      return "none";
    }
  };
  const files = defineMediaKind<LinkMediaRequires & BaseContext>({
    name: "files",
    accept: "*",
    sizes: FILES_SIZES,
    maxBytes: FILES_MAX_BYTES,
    cacheControl: "no-store",
    ...dropUploadHooks(options),
    // A visitor has no account: nothing waits for a later scan.
    ...scanOption<LinkMediaRequires & BaseContext>(options.scanning, {
      onUnavailable: "refuse",
      uploadOf: scannedDrop(options),
      recorded: true,
    }),
    authorizeRead: async (ctx, key) => {
      if (!options.bucket) return { code: "unavailable" };
      try {
        const read = await mayReadByGrant(
          {
            core: ctx.tenancy.core,
            databaseOf: options.databaseOf,
            gate: options.gate,
          },
          {
            key,
            grant: ctx.request.headers.get(LINK_GRANT_HEADER),
            sized: ctx.pathParams["size"] !== undefined,
            head: ctx.request.method === "HEAD",
          },
        );
        if (!read) return false;
      } catch (error) {
        if (!(error instanceof GraphQLError)) throw error;
        return { code: "unavailable", status: 503 };
      }
      for (const [name, value] of Object.entries(privacy)) {
        ctx.set.headers.set(name, value);
      }
      return true;
    },
  });
  return mediaRoutes<LinkMediaRequires>([files as never], {
    // Never reached without a bucket: the kind refuses first.
    bucket: options.bucket ?? ({} as MediaBucket),
    prefix: "/link-media",
    keyPrefix: async (ctx) =>
      workspacePrefix(await prefixOf((ctx as unknown as BaseContext).request)),
    refusal,
    uploaded: dropUploaded(options),
  });
}
