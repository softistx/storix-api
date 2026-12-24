import type { MediaBucket } from "@softistx/alxia-media";
import type { Auditor } from "@/core/audit";
import type { Context } from "@/http/context";
import type { TokenStore } from "@/modules/client-apps/public";
import type { ExtractionQueue, RenditionsQueue } from "@/modules/files/public";
import type { GrantDeps } from "./services/grant.service";

// What the public routes take from the app, besides the request.
export interface PublicOptions {
  bucket: MediaBucket | undefined;
  renditions: RenditionsQueue | undefined;
  extraction: ExtractionQueue | undefined;
  databaseOf: GrantDeps["databaseOf"];
  tokens: TokenStore;
  auditor: Auditor;
  notify: Context["notify"];
}

// What they read of the request the base built.
export type PublicRequest = Pick<
  Context,
  "request" | "tenancy" | "limits" | "ip"
>;

export const grantDeps = (
  ctx: PublicRequest,
  options: PublicOptions,
): GrantDeps => ({
  core: ctx.tenancy.core,
  databaseOf: options.databaseOf,
  tokens: options.tokens,
  limits: ctx.limits,
});
