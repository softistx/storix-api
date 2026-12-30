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
  scanOption,
  workspacePrefix,
} from "@/core/storage";
import {
  type MediaContext,
  type MediaOptions,
  mediaGate,
} from "./public.media.hooks";
import type { PublicRequest } from "./public.options";
import { publicHeaders } from "./public.refusal";
import { bindKey } from "./services/ledger.service";
import { reads } from "./services/media.service";

// Nothing under /public is indexed, cached or passed on as a referrer.
const privacy = {
  "x-robots-tag": "noindex",
  "referrer-policy": "no-referrer",
};

const mark = (ctx: BaseContext, headers: Iterable<[string, string]>) => {
  for (const [name, value] of headers) ctx.set.headers.set(name, value);
};

// `/public/media/files`: the `files` kind behind a scoped token.
// `GET <key>[/<size>]` reads a file of the token's folder, `PUT` uploads for an
// UPLOAD token, to be added by `publicAddFile`.
export function publicMediaRoutes(options: MediaOptions) {
  const gate = mediaGate(options);
  const files = defineMediaKind<PublicRequest & BaseContext>({
    name: "files",
    accept: "*",
    sizes: FILES_SIZES,
    maxBytes: FILES_MAX_BYTES,
    cacheControl: "no-store",
    // A token is no account: nothing waits for a later scan.
    ...scanOption<PublicRequest & BaseContext>(options.scanning, {
      onUnavailable: "refuse",
      uploadOf: async (ctx) => {
        const found = await gate.grant(ctx as MediaContext, "UPLOAD");
        return {
          workspaceId: found.workspaceId,
          database: found.database,
          actor: {
            type: "CLIENT",
            id: found.bindingId,
            label: found.subject,
          },
          target: { type: "FOLDER", id: found.folderId },
        };
      },
      recorded: true,
    }),
    authorizeRead: async (ctx, key) => {
      if (!options.bucket) return { code: "unavailable" };
      const found = await gate.held(ctx, async () =>
        reads(await gate.enter(ctx, "READ"), key),
      );
      if (found === true) mark(ctx, Object.entries(privacy));
      return found;
    },
    authorizeWrite: (ctx) =>
      options.bucket
        ? gate.held(ctx, async () => {
            await gate.enter(ctx, "UPLOAD");
            return true;
          })
        : { code: "unavailable" },
    throttle: gate.throttle,
    quota: (ctx, upload) => gate.held(ctx, () => gate.quota(ctx, upload)),
  });

  function refusal(refused: MediaRefusal, ctx: BaseContext) {
    mark(ctx, Object.entries(privacy));
    const error = gate.refused.get(ctx.request);
    if (!error) return refusalReply(refused, ctx);
    mark(ctx, publicHeaders(error));
    const { http, ...extensions } = error.extensions;
    const status = (http as { status?: number } | undefined)?.status ?? 400;
    return ctx.reply(status as StatusCode, {
      errors: [{ message: error.message, extensions }],
    });
  }

  // A key's prefix is named before the hooks run, so it comes from the token
  // itself; the hooks check that same token, and word its refusal.
  const prefixOf = async (ctx: MediaContext) => {
    try {
      return (await gate.grant(ctx, "READ")).workspaceId;
    } catch (error) {
      if (!(error instanceof GraphQLError)) throw error;
      return "none";
    }
  };

  return mediaRoutes<PublicRequest>([files as never], {
    // Never reached without a bucket: the kind refuses first.
    bucket: options.bucket ?? ({} as MediaBucket),
    prefix: "/public/media",
    keyPrefix: async (ctx) =>
      workspacePrefix(await prefixOf(ctx as unknown as MediaContext)),
    refusal,
    uploaded: async (uploaded, ctx) => {
      const { key, contentType, size, scan } = uploaded;
      const found = await gate.grant(ctx as unknown as MediaContext, "UPLOAD");
      await bindKey(found, key);
      return { key, contentType, size, ...(scan && { scan }) };
    },
  });
}
