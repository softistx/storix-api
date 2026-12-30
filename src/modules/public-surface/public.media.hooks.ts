import type { BaseContext } from "@softistx/alxia";
import type { MediaDenial, MediaUploadIntent } from "@softistx/alxia-media";
import { GraphQLError } from "graphql";
import { accepts } from "@/core/shared/accept.rules";
import { hashToken } from "@/core/shared/secrets.utils";
import {
  FILES_MAX_BYTES,
  type Scanning,
  type UploadLimit,
} from "@/core/storage";
import { hasRoom, workspacesMongo } from "@/core/workspaces";
import type { TokenMode } from "@/modules/client-apps/public";
import {
  grantDeps,
  type PublicOptions,
  type PublicRequest,
} from "./public.options";
import { limitReached, unsupportedType } from "./public-surface.errors";
import { bearerOf } from "./public-surface.rules";
import { admit, type Grant, grantFor } from "./services/grant.service";
import { usedBy } from "./services/ledger.service";

export type MediaContext = BaseContext & PublicRequest;

export interface MediaOptions extends PublicOptions {
  uploadLimit: UploadLimit;
  scanning?: Scanning | undefined;
}

// The hooks of `/public/media` answer a denial; the refusal behind it is kept
// here for the `refusal` hook to word.
export function mediaGate(options: MediaOptions) {
  const refused = new WeakMap<Request, GraphQLError>();

  async function held<T>(
    ctx: MediaContext,
    run: () => Promise<T>,
  ): Promise<T | MediaDenial> {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof GraphQLError)) throw error;
      refused.set(ctx.request, error);
      const http = error.extensions["http"] as { status?: number } | undefined;
      return { code: "forbidden", status: (http?.status ?? 400) as never };
    }
  }

  const callerOf = (request: Request) => ({
    token: bearerOf(request.headers.get("authorization")),
    origin: request.headers.get("origin") ?? "",
  });

  const grant = (ctx: MediaContext, mode: TokenMode): Promise<Grant> =>
    grantFor(grantDeps(ctx, options), callerOf(ctx.request), mode);

  // The first hook of a request: it is counted here, once.
  async function enter(ctx: MediaContext, mode: TokenMode) {
    await ctx.limits.publicAddress(ctx.ip);
    await admit(grantDeps(ctx, options), ctx.request);
    return grant(ctx, mode);
  }

  async function quota(ctx: MediaContext, upload: MediaUploadIntent) {
    const found = await grant(ctx, "UPLOAD");
    // A body that declares no length is counted at the largest.
    const needed = upload.declared ?? FILES_MAX_BYTES;
    // The family of `image/*` is settled once the bytes are checked.
    if (!accepts(found.accept, upload.type, () => true)) {
      throw unsupportedType();
    }
    const used = await usedBy(found);
    const past =
      (found.maxFiles !== null && used.files + 1 > found.maxFiles) ||
      (found.maxBytes !== null && used.bytes + needed > found.maxBytes);
    if (past) throw limitReached();
    const core = workspacesMongo(ctx.tenancy.core);
    return (await hasRoom(core, found.workspaceId, needed))
      ? (true as const)
      : ({ code: "quota_exceeded", status: 413 } as const);
  }

  // Seconds to wait when the token has uploaded too much lately, or `true`.
  const throttle = async (ctx: MediaContext) => {
    const wait = await options.uploadLimit(
      `public:${hashToken(callerOf(ctx.request).token)}`,
    );
    return wait === 0 ? (true as const) : wait;
  };

  return { refused, held, grant, enter, quota, throttle };
}
