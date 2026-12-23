import {
  addMember,
  everMember,
  type MemberJoinWiring,
  type MembersMongo,
  memberJoined,
} from "../../members";
import { isRole } from "../utils/role.utils";

// An invitation that was accepted: the account that accepted it joins its
// workspace with the invited role. This runs inside the accept, after the
// claim. A person who is already a member keeps their row and role: the invitation was issued
// before they joined another way, and accepting it must not demote an owner.
// The actor of the new row is the inviter, or the person themselves for an
// invitation the system issued.
export async function joinWorkspace(
  mongo: MembersMongo,
  accepted: {
    scope: string;
    role: string;
    accountId: string;
    invitedBy: string | null;
  },
  wiring: MemberJoinWiring,
): Promise<void> {
  if (!isRole(accepted.role)) {
    // Unreachable: `authorize` only lets a workspace role be issued.
    throw new Error(`invitation to ${accepted.scope}: unknown role`);
  }
  const member = await addMember(mongo, {
    workspaceId: accepted.scope,
    accountId: accepted.accountId,
    role: accepted.role,
    actorId: accepted.invitedBy ?? accepted.accountId,
  });
  await memberJoined(wiring, member);
}

// Finishes an accept whose request died between the claim and the join. Only an
// account that never had a row: a removed or departed member keeps theirs, and
// an accepted invitation must not bring them back.
export async function resumeJoin(
  mongo: MembersMongo,
  accepted: Parameters<typeof joinWorkspace>[1],
  wiring: MemberJoinWiring,
): Promise<boolean> {
  if (await everMember(mongo, accepted.scope, accepted.accountId)) return false;
  await joinWorkspace(mongo, accepted, wiring);
  return true;
}
