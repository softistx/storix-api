import { toObjectId } from "@softistx/mongo";
import { isClientOwner } from "@/core/clients/owner";
import { workspacesNotFound } from "../members.errors";
import { membersMongo } from "../models";
import type { MembersMongo } from "./members.service";

// Who is asking, for the reads that depend on more than the account: the
// account (what a node's `ownerId` holds) and the member row of the
// workspace (what a grant on a member and a team's `memberIds` hold).
export interface Seat {
  accountId: string;
  memberId: string;
  // An owner or admin of the workspace: they may read the client apps' files.
  admin?: true;
}

// What a service takes as the caller: a seat, or a bare account id for the
// callers that have no member to speak of (a sweep, a retention job, a spec of
// the owner's own tree). A bare account reaches what it owns and the grants
// that name no member or team: none.
export type Who = string | Seat;

export const accountOf = (who: Who): string =>
  typeof who === "string" ? who : who.accountId;

export const memberOf = (who: Who): string | null =>
  typeof who === "string" ? null : who.memberId;

// The seat of an account in a workspace: its current member row's id, or null
// for an account that is not (or no longer) a member.
export async function seatOf(
  mongo: MembersMongo,
  workspaceId: string,
  accountId: string,
): Promise<Seat | null> {
  const member = await mongo.db.members.findFirst({
    workspaceId: toObjectId(workspaceId),
    accountId,
    removedAt: null,
  });
  if (!member) return null;
  const admin = member.role === "OWNER" || member.role === "ADMIN";
  return { accountId, memberId: member.id, ...(admin && { admin }) };
}

// The caller's seat in the request's workspace: its account and its member
// row. The guard has proved the membership, so a missing row is a member who
// left between the guard and here: the workspace is then a 404, as for any
// account that is not a member. A client app has no member row: it reaches
// what it owns, as a bare account.
export async function callerSeat(
  scope: { readonly core: unknown; readonly tenant: { readonly id: string } },
  accountId: string,
): Promise<Who> {
  if (isClientOwner(accountId)) return accountId;
  const seat = await seatOf(
    membersMongo(scope.core),
    scope.tenant.id,
    accountId,
  );
  if (!seat) throw workspacesNotFound();
  return seat;
}
