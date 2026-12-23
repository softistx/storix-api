import {
  addMember,
  insertMember,
  type MemberJoinWiring,
  type MembersMongo,
  memberJoined,
} from "../../members";
import { joinInput } from "../utils/join.utils";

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
  const member = await addMember(mongo, joinInput(accepted));
  await memberJoined(wiring, member);
}

// Finishes an accept whose request died between the claim and the join. It only
// ever adds a row: a member keeps their role, and a removed or departed one is
// not brought back by an accepted invitation.
export async function resumeJoin(
  mongo: MembersMongo,
  accepted: Parameters<typeof joinWorkspace>[1],
  wiring: MemberJoinWiring,
): Promise<boolean> {
  const member = await insertMember(mongo, joinInput(accepted));
  if (!member) return false;
  await memberJoined(wiring, member);
  return true;
}
