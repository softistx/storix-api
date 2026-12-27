import { toObjectId } from "@softistx/mongo";
import type { WorkspacePatch } from "../workspaces.rules";
import type { WorkspacesMongo } from "./workspaces.service";

export interface WorkspaceProfile {
  name: string;
  logoKey: string | null;
  iconName: string | null;
}

// Writes a workspace's name and picture and answers what they were before, in
// one operation, so each writer knows the logo it replaced; `null` for an
// unknown workspace. Like the settings, it leaves the row's `version` alone (a
// rename never fails a concurrent settings change).
export async function updateProfile(
  mongo: WorkspacesMongo,
  workspaceId: string,
  patch: WorkspacePatch,
): Promise<WorkspaceProfile | null> {
  const before = await mongo.db.workspaces.raw.findOneAndUpdate(
    { _id: toObjectId(workspaceId) },
    { $set: { ...patch, updatedAt: new Date() } },
    { returnDocument: "before" },
  );
  return before
    ? {
        name: before.name,
        logoKey: before.logoKey ?? null,
        iconName: before.iconName ?? null,
      }
    : null;
}

// The active workspace that shows this logo, or `null`.
export async function workspaceOfLogo(
  mongo: WorkspacesMongo,
  logoKey: string,
): Promise<string | null> {
  const found = await mongo.db.workspaces.findFirst({
    logoKey,
    status: "active",
  });
  return found?.id ?? null;
}
