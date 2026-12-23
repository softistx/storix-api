import { requireWorkspacePermission } from "@/core/access";
import { memberActor } from "@/core/audit";
import { callerSeat, type Who } from "@/core/members";
import type { Context } from "@/http/context";
import { nodesMongo } from "@/modules/nodes/public";
import {
  nodeToShare,
  ownerOnly,
  reaches,
  rolesOn,
} from "@/modules/shares/public";
import { linkNotFound } from "./links.errors";
import type { LinkDoc } from "./models";
import { type LinkStores, linkOf } from "./services";

// Who asks, and what a link operation needs of the request. `admin` says whether
// they run the workspace (OWNER or ADMIN): they list and revoke every link of it.
export async function linkCaller(
  ctx: Context,
  permission: "nodes:read" | "nodes:manage",
) {
  const { principal: who, scope } = await requireWorkspacePermission(
    ctx,
    permission,
  );
  const seat = await callerSeat(scope, who.accountId);
  const stores: LinkStores = {
    database: scope.mongo,
    core: ctx.tenancy.core,
    workspaceId: scope.tenant.id,
    hasher: ctx.identity.hasher,
  };
  return {
    seat,
    stores,
    accountId: who.accountId,
    admin: ctx.access.roleCan(scope.member, "workspace:manage"),
    done: {
      workspaceId: scope.tenant.id,
      actor: memberActor(who),
      ip: ctx.ip,
      auditor: ctx.audit,
    },
  };
}

// The link the caller may change, with its node: a link not revoked, of a live
// node the caller owns or edits.
export async function linkToChange(database: unknown, seat: Who, id: string) {
  const link = await linkOf(database, id);
  if (link.revokedAt) throw linkNotFound();
  const node = await nodeToShare(database, seat, link.nodeId.toHexString());
  return { link, node };
}

// The link the caller may revoke: its maker, an administrator, or whoever owns
// or edits its node (trashed or not).
export async function linkToRevoke(
  database: unknown,
  who: { seat: Who; accountId: string; admin: boolean },
  id: string,
): Promise<{ link: LinkDoc; node: { name: string; type: string } | null }> {
  const link = await linkOf(database, id);
  const node =
    (await nodesMongo(database).db.nodes.findFirst({ _id: link.nodeId })) ??
    null;
  if (who.admin || link.createdBy === who.accountId) return { link, node };
  const [role] = node
    ? await rolesOn(database, who.seat, [
        {
          _id: node._id,
          ancestors: node.ancestors,
          ownerId: node.ownerId,
          trashed: node.trashedAt !== null,
        },
      ])
    : [null];
  if (!role) throw linkNotFound();
  if (!reaches(role, "EDITOR")) throw ownerOnly();
  return { link, node };
}
