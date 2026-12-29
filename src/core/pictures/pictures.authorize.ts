import type { AccountPictures, Principal } from "@/core/identity";
import { type MembersMongo, membershipsOfAccount } from "@/core/members";
import type { PlatformOperators } from "@/core/platform";
import { type WorkspacesMongo, workspacesOfAccount } from "@/core/workspaces";

export type PictureAudience = {
  members: MembersMongo;
  workspaces: WorkspacesMongo;
  operators: Pick<PlatformOperators, "roleOf">;
  pictures: Pick<AccountPictures, "keysOf">;
};

// Who sees whose picture: their own; that of someone they are a member of an
// open workspace with; and, as an operator, that of another current operator.
// Being an operator opens no workspace member's picture. Only a signed-in
// account asks: anonymous requests, client apps, access tokens and share links
// have no viewer.
export async function canSeePicture(
  audience: PictureAudience,
  viewer: Principal | null,
  accountId: string,
): Promise<boolean> {
  if (!viewer) return false;
  if (viewer.accountId === accountId) return true;
  if (await sharesWorkspace(audience, viewer.accountId, accountId)) return true;
  return bothOperators(audience, viewer, accountId);
}

// Three indexed reads: the viewer's workspaces, then the other's memberships.
async function sharesWorkspace(
  { members, workspaces }: PictureAudience,
  viewerId: string,
  accountId: string,
): Promise<boolean> {
  const mine = await workspacesOfAccount(workspaces, viewerId);
  if (mine.length === 0) return false;
  const ids = new Set(mine.map(({ workspace }) => workspace.id));
  const theirs = await membershipsOfAccount(members, accountId);
  return theirs.some((row) => ids.has(row.workspaceId.toHexString()));
}

async function bothOperators(
  { operators, pictures }: PictureAudience,
  { issuer, subject }: Principal,
  accountId: string,
): Promise<boolean> {
  if ((await operators.roleOf({ issuer, subject })) === null) return false;
  for (const key of await pictures.keysOf(accountId)) {
    if ((await operators.roleOf(key)) !== null) return true;
  }
  return false;
}
