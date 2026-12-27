import { suspended } from "./workspaces.errors";

// A workspace the platform's operators suspended is read-only for everyone.
export const isSuspended = (workspace: { suspendedAt: Date | null }): boolean =>
  workspace.suspendedAt !== null;

// What every write path asks first when it already holds the workspace.
export function assertNotSuspended(workspace: {
  suspendedAt: Date | null;
}): void {
  if (isSuspended(workspace)) throw suspended();
}
