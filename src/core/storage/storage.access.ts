import { requireMember } from "@softistx/alxia-access";
import type { MediaDenial } from "@softistx/alxia-media";
import { GraphQLError } from "graphql";
import type { WorkspaceScope } from "@/core/access/ports";
import { apiRefusal } from "@/core/access/refusals";
import { clientMediaKinds } from "@/core/clients";
import { isSuspended } from "@/core/workspaces";
import type { MediaRequires } from "./storage.context";
import type { FileReader } from "./storage.keys";

// Who may touch /media: a member of the request's workspace (the
// `x-storix-workspace` header), signed in, or a client app bound to it, whose
// scopes decide the kind it reaches (src/core/clients). The refusals are denials the
// routes' `refusal` hook words as catalogue codes (storage.refusal.ts).
export type Access =
  | {
      ok: true;
      workspaceId: string;
      accountId: string;
      // Read-only: the platform's operators suspended it.
      suspended: boolean;
      // The workspace's scope: its database, for the module that knows keys.
      scope: { readonly mongo: unknown; readonly core: unknown };
    }
  | { ok: false; denial: MediaDenial };

export async function accessOf(ctx: MediaRequires): Promise<Access> {
  // The request's middleware already checked the client's binding.
  if (ctx.client) {
    return {
      ok: true,
      workspaceId: ctx.client.scope.tenant.id,
      accountId: ctx.client.accountId,
      suspended: isSuspended(ctx.client.scope.tenant),
      scope: ctx.client.scope,
    };
  }
  const viewer = ctx.viewer;
  if (!viewer) return { ok: false, denial: { code: "unauthenticated" } };
  try {
    const scope = await requireMember(ctx.guard);
    return {
      ok: true,
      workspaceId: scope.tenant.id,
      accountId: viewer.accountId,
      suspended: isSuspended((scope as WorkspaceScope).tenant),
      scope,
    };
  } catch (error) {
    const mapped = apiRefusal(error);
    const code =
      mapped instanceof GraphQLError ? mapped.extensions["code"] : undefined;
    if (code === "workspaces.errors.workspace-required") {
      return { ok: false, denial: { code: "workspace_required", status: 400 } };
    }
    // An unknown workspace and one the caller is not in are the same 404.
    return { ok: false, denial: { code: "not_found", status: 404 } };
  }
}

const lacks = (ctx: MediaRequires, use: "read" | "write") =>
  ctx.client !== null &&
  !ctx.client.scopes.includes(clientMediaKinds.files[use]);

const noScope = { code: "forbidden", status: 403 };

// A write in a suspended workspace (storage.refusal.ts words it).
export const suspendedDenial = { code: "suspended", status: 403 } as const;

// Uploads of `files`: any member, or a client with the write scope; what may be
// recorded is `addFile`'s to check.
export async function authorizeWrite(ctx: MediaRequires) {
  if (lacks(ctx, "write")) return noScope;
  const access = await accessOf(ctx);
  if (!access.ok) return access.denial;
  return access.suspended ? suspendedDenial : true;
}

// Uploads of a kind that is not recorded as files (avatars): who may read it,
// outside a suspended workspace.
export async function authorizeAvatarWrite(ctx: MediaRequires) {
  if (ctx.client) return noScope;
  const access = await accessOf(ctx);
  if (!access.ok) return access.denial;
  return access.suspended ? suspendedDenial : true;
}

// Reads of a kind that is not recorded as files (avatars): a member of the
// workspace; the key's own workspace is the prefix, so another workspace's key
// is a missing object. No client app reaches them.
export async function authorizeRead(ctx: MediaRequires) {
  if (ctx.client) return noScope;
  const access = await accessOf(ctx);
  return access.ok ? true : access.denial;
}

// Reads of `files`: a member of the workspace, and a key some node the
// caller owns or reads through a share holds (the check is `files`'s, passed in: storage.keys.ts). An
// object nobody recorded, another member's file and a missing key are one 404.
export async function authorizeFileRead(
  ctx: MediaRequires,
  key: string,
  fileReader: FileReader,
) {
  if (lacks(ctx, "read")) return noScope;
  const access = await accessOf(ctx);
  if (!access.ok) return access.denial;
  const allowed = await fileReader(access.scope.mongo, {
    key,
    accountId: access.accountId,
    workspaceId: access.workspaceId,
    core: access.scope.core,
  });
  return allowed ? true : { code: "not_found", status: 404 };
}

export const workspacePrefix = (workspaceId: string) =>
  `workspaces/${workspaceId}`;

// `workspaces/<id>`, so a request reaches only its own workspace's objects
// (plan §3.4). A caller who is no member gets a prefix that holds nothing.
export async function keyPrefix(ctx: MediaRequires): Promise<string> {
  const access = await accessOf(ctx);
  return workspacePrefix(access.ok ? access.workspaceId : "none");
}
