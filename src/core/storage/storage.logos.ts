import type { MediaDenial } from "@softistx/alxia-media";
import type { WorkspaceScope } from "@/core/access/ports";
import { membershipOf, membersMongo } from "@/core/members";
import { workspaceOfLogo, workspacesMongo } from "@/core/workspaces";
import { accessOf, suspendedDenial, workspacePrefix } from "./storage.access";
import type { MediaRequires } from "./storage.context";

// The `logos` kind. A logo is written in the request's workspace by who
// manages it, and read by any member of the workspace that shows it, whatever
// workspace the request names: a switcher draws several workspaces at once, and
// a picture's URL carries no header. So only a logo in use is ever served.

const unknown: MediaDenial = { code: "not_found", status: 404 };

// The prefix of a read: the one of the workspace that shows the key.
export async function logoReadPrefix(
  ctx: MediaRequires,
  key: string,
): Promise<string> {
  const owner = await workspaceOfLogo(workspacesMongo(ctx.tenancy.core), key);
  return workspacePrefix(owner ?? "none");
}

export async function authorizeLogoRead(ctx: MediaRequires, key: string) {
  // No client app reaches a logo.
  if (ctx.client) return unknown;
  const viewer = ctx.viewer;
  if (!viewer) return { code: "unauthenticated" };
  const owner = await workspaceOfLogo(workspacesMongo(ctx.tenancy.core), key);
  if (!owner) return unknown;
  const members = membersMongo(ctx.tenancy.core);
  const role = await membershipOf(members)(owner, viewer.accountId);
  return role ? true : unknown;
}

export async function authorizeLogoWrite(ctx: MediaRequires) {
  const forbidden: MediaDenial = { code: "forbidden", status: 403 };
  if (ctx.client) return forbidden;
  const access = await accessOf(ctx);
  if (!access.ok) return access.denial;
  const { member } = access.scope as WorkspaceScope;
  if (!ctx.guard.access.roleCan(member, "workspace:manage")) return forbidden;
  return access.suspended ? suspendedDenial : true;
}
