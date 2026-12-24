import { alxia, type StatusCode } from "@softistx/alxia";
import { publicOperations } from "./public.operations";
import {
  grantDeps,
  type PublicOptions,
  type PublicRequest,
} from "./public.options";
import { refusalOf } from "./public.refusal";
import type { PublicContext } from "./public.resolvers";
import { publicSchema } from "./public.schema";
import { persistedOnly } from "./public-surface.errors";
import { persistedCall } from "./public-surface.rules";
import { admit, grantFor } from "./services/grant.service";
import { executeOperation } from "./utils";

// The address is counted before anything is read, and a request that is not a
// persisted operation is refused before its token is.
async function run(ctx: PublicRequest, options: PublicOptions) {
  const deps = grantDeps(ctx, options);
  await deps.limits.publicAddress(ctx.ip);
  const body: unknown = await ctx.request.json().catch(() => null);
  const call = persistedCall(body, publicOperations);
  if (!call) throw persistedOnly();
  const caller = await admit(deps, ctx.request);
  const context: PublicContext = {
    grant: (mode, nodeId) => grantFor(deps, caller, mode, nodeId ?? undefined),
    write: {
      core: deps.core,
      bucket: options.bucket,
      renditions: options.renditions,
      extraction: options.extraction,
      auditor: options.auditor,
      notify: options.notify,
      ip: ctx.ip,
    },
  };
  return executeOperation(publicSchema, call, context);
}

// `POST /public/graphql`: persisted operations, for a scoped token.
export const publicGraphqlRoute = (options: PublicOptions) =>
  alxia().post("/public/graphql", async (ctx) => {
    ctx.set.headers.set("cache-control", "no-store");
    let failure: unknown;
    try {
      const result = await run(ctx as unknown as PublicRequest, options);
      const [error] = result.errors ?? [];
      if (!error) return ctx.reply(200, result);
      failure = error;
    } catch (error) {
      failure = error;
    }
    const { status, body, headers } = refusalOf(failure);
    for (const [name, value] of headers) ctx.set.headers.set(name, value);
    return ctx.reply(status as StatusCode, body);
  });
