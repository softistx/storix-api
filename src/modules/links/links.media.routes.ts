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
  workspacePrefix,
} from "@/core/storage";
import type { Context } from "@/http/context";
import { linkNotFound } from "./links.errors";
import { LINK_GRANT_HEADER } from "./links.visitor.support";
import { grantWorkspace, type LinkGate, mayReadByGrant } from "./services";

type LinkMediaRequires = Pick<Context, "tenancy">;

interface Options {
  bucket: MediaBucket | undefined;
  databaseOf: (workspaceId: string) => Promise<unknown>;
  gate: LinkGate;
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
  if (refused.status !== 404) return refusalReply(refused, ctx);
  const { message, extensions } = linkNotFound();
  const { http: _http, ...shown } = extensions;
  return ctx.reply(404 as StatusCode, {
    errors: [{ message, extensions: shown }],
  });
}

// `GET /link-media/files/<key>[/<size>]`: /media's `files`, with its ranges and
// headers, for the grant in `x-storix-link-grant` alone. Nothing is written
// here.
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
    authorizeWrite: () => false,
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
  });
}
