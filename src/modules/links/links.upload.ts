import type { BaseContext } from "@softistx/alxia";
import type { MediaDenial, MediaUploadIntent } from "@softistx/alxia-media";
import { GraphQLError } from "graphql";
import { FILES_MAX_BYTES } from "@/core/storage";
import {
  hasRoom,
  isWorkspaceSuspended,
  workspacesMongo,
} from "@/core/workspaces";
import type { Context } from "@/http/context";
import { LINK_GRANT_HEADER } from "./links.visitor.support";
import { accepts, capPassed } from "./rules";
import { dropGrant, type LinkGate } from "./services";

type UploadContext = BaseContext & Pick<Context, "tenancy" | "ip">;

interface Options {
  bucket: unknown;
  databaseOf: (workspaceId: string) => Promise<unknown>;
  gate: LinkGate;
}

const NOT_FOUND: MediaDenial = { code: "not_found", status: 404 };
const LIMIT: MediaDenial = { code: "drop_limit", status: 409 };
const CLOSED: MediaDenial = { code: "drop_closed", status: 409 };
const SUSPENDED: MediaDenial = { code: "suspended", status: 403 };

// The request's drop grant, checked as every use of a grant is; a refusal when
// there is none, and 503 when it cannot be checked.
async function withGrant<T>(
  options: Options,
  ctx: UploadContext,
  run: (held: Awaited<ReturnType<typeof dropGrant>>) => Promise<T>,
): Promise<T | MediaDenial> {
  try {
    const held = await dropGrant(
      {
        core: ctx.tenancy.core,
        databaseOf: options.databaseOf,
        gate: options.gate,
      },
      ctx.request.headers.get(LINK_GRANT_HEADER),
    );
    return await run(held);
  } catch (error) {
    if (!(error instanceof GraphQLError)) throw error;
    const status = error.extensions["http"] as { status?: number } | undefined;
    return status?.status === 404
      ? NOT_FOUND
      : { code: "unavailable", status: 503 };
  }
}

// What `PUT /link-media/files` asks before it reads a byte. The caps here only
// spare the upload: `addDroppedFile` decides for good. A body that declares no
// length is counted at the largest.
export const dropUploadHooks = (options: Options) => ({
  authorizeWrite: (ctx: UploadContext) =>
    options.bucket
      ? withGrant(options, ctx, async ({ workspaceId }) => {
          const core = workspacesMongo(ctx.tenancy.core);
          return (await isWorkspaceSuspended(core, workspaceId))
            ? SUSPENDED
            : true;
        })
      : { code: "unavailable" },
  // 30 uploads an hour per address and link.
  throttle: async (ctx: UploadContext) => {
    const verdict = await withGrant(options, ctx, async (held) => {
      const wait = await options.gate.dropUpload(
        held.link.id,
        ctx.ip ?? "unknown",
      );
      return wait === 0 ? true : wait;
    });
    // A grant or a limit that cannot be checked: wait and try again.
    return typeof verdict === "object" ? 60 : verdict;
  },
  quota: (ctx: UploadContext, upload: MediaUploadIntent) =>
    withGrant(options, ctx, async (held) => {
      const { link, workspaceId } = held;
      const needed = upload.declared ?? FILES_MAX_BYTES;
      // The family of `image/*` is settled once the bytes are checked.
      const typed = accepts(link.accept ?? [], upload.type, () => true);
      if (!typed || capPassed(link, needed) !== null) return LIMIT;
      const core = workspacesMongo(ctx.tenancy.core);
      return (await hasRoom(core, workspaceId, needed)) ? true : CLOSED;
    }),
});

// Whose upload a scan's verdict is about: the drop link's.
export const scannedDrop = (options: Options) => async (ctx: UploadContext) => {
  const { link, workspaceId, database } = await dropGrant(
    {
      core: ctx.tenancy.core,
      databaseOf: options.databaseOf,
      gate: options.gate,
    },
    ctx.request.headers.get(LINK_GRANT_HEADER),
  );
  return {
    workspaceId,
    database,
    actor: {
      type: "LINK" as const,
      id: link.id,
      label: link.label ?? "link",
    },
    target: { type: "FOLDER", id: String(link.nodeId) },
  };
};

// Ties the stored object to the grant that sent it: no other may register it.
export const dropUploaded =
  (options: Options) =>
  async (
    uploaded: {
      key: string;
      contentType: string;
      size: number;
      scan?: string;
    },
    ctx: unknown,
  ) => {
    const { request, tenancy } = ctx as UploadContext;
    const held = await dropGrant(
      {
        core: tenancy.core,
        databaseOf: options.databaseOf,
        gate: options.gate,
      },
      request.headers.get(LINK_GRANT_HEADER),
    );
    await options.gate.saveUpload(
      uploaded.key,
      held.grantHash,
      held.record.until - Date.now(),
    );
    const { key, contentType, size, scan } = uploaded;
    return { key, contentType, size, ...(scan && { scan }) };
  };
