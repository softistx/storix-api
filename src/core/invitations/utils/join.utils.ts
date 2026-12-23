import { isRole } from "./role.utils";

// The member row an accepted invitation asks for. The actor of the new row is
// the inviter, or the person themselves for an invitation the system issued.
export function joinInput(accepted: {
  scope: string;
  role: string;
  accountId: string;
  invitedBy: string | null;
}) {
  if (!isRole(accepted.role)) {
    // Unreachable: `authorize` only lets a workspace role be issued.
    throw new Error(`invitation to ${accepted.scope}: unknown role`);
  }
  return {
    workspaceId: accepted.scope,
    accountId: accepted.accountId,
    role: accepted.role,
    actorId: accepted.invitedBy ?? accepted.accountId,
  };
}
