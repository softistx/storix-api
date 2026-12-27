import {
  type Permission,
  requireMember,
  requirePermission,
} from "@softistx/alxia-access";
import type { Principal } from "@/core/identity";
import { assertNotSuspended } from "@/core/workspaces";
import type { Context } from "@/http/context";
import { unauthenticated } from "@/i18n/fail";
import type { WorkspaceScope } from "./ports";
import { apiRefusal } from "./refusals";

// What a workspace operation gets after its guard: the caller and the
// workspace's scope (its database, the caller's role).
export interface Guarded {
  principal: Principal;
  scope: WorkspaceScope;
}

// The signed-in person behind an operation, or 401.
function sessionOf(ctx: Context): Principal {
  if (!ctx.viewer) throw unauthenticated();
  return ctx.viewer;
}

// A mutation writes: a suspended workspace refuses it. A query, and what a
// loader reads for it, stays open.
function assertWritable(
  ctx: Context,
  { tenant }: Pick<WorkspaceScope, "tenant">,
): void {
  if (ctx.mutating) assertNotSuspended(tenant);
}

async function guarded(ctx: Context, check: () => Promise<WorkspaceScope>) {
  const principal = sessionOf(ctx);
  let scope: WorkspaceScope;
  try {
    scope = await check();
  } catch (error) {
    throw apiRefusal(error);
  }
  // Last, after 401, 400, 404 and 403.
  assertWritable(ctx, scope);
  return { principal, scope } satisfies Guarded;
}

// Guard first in every resolver of a workspace: the request's workspace (the
// tenant header), the caller's membership and the permission their role holds.
// Order of refusals: 401 (no session), 400 (no header), 404 (unknown
// workspace or not a member), 403 (the role lacks the permission).
export const requireWorkspacePermission = (
  ctx: Context,
  permission: Permission,
): Promise<Guarded> =>
  guarded(ctx, () => requirePermission(ctx.guard, permission));

// Any member of the request's workspace, whatever the role.
export const requireWorkspaceMember = (ctx: Context): Promise<Guarded> =>
  guarded(ctx, () => requireMember(ctx.guard));

// Who acts on files: a signed-in person, or a machine client with a binding.
export interface NodeCaller {
  accountId: string;
  name: string;
}

export interface NodeGuarded {
  principal: NodeCaller;
  scope: Omit<WorkspaceScope, "member">;
}

// The guard of the operations a client may also call (src/core/clients): a
// client's binding stands for the membership and the permission, and its scope
// was checked against the operation before any resolver ran. Every other
// operation keeps the person's guards, which refuse a client 401.
export async function requireNodeAccess(
  ctx: Context,
  permission: Permission,
): Promise<NodeGuarded> {
  if (!ctx.client) return requireWorkspacePermission(ctx, permission);
  const { accountId, name, scope } = ctx.client;
  assertWritable(ctx, scope);
  return { principal: { accountId, name }, scope };
}

// Whether the request is from a member who runs the workspace. A client app
// never does.
export async function runsWorkspace(
  ctx: Context,
  permission: Permission,
): Promise<boolean> {
  if (ctx.client) return false;
  const { scope } = await requireWorkspacePermission(ctx, permission);
  return ctx.access.roleCan(scope.member, "workspace:manage");
}

// The session of an operation that needs no workspace in the request
// (createWorkspace, myWorkspaces).
export const requireAccountSession = sessionOf;
