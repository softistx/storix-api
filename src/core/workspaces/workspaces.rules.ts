import { isMediaKey } from "@softistx/alxia-media";
import {
  blankName,
  invalidIconName,
  logoAndIcon,
  logoNotFound,
  suspended,
} from "./workspaces.errors";

// A catalogue icon, `family/type/name`.
const ICON_NAME = /^[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+$/;
const ICON_NAME_MAX = 100;

// What `updateWorkspace` was asked: a key left out keeps the stored value.
export interface WorkspaceChanges {
  name?: string | null | undefined;
  logoKey?: string | null | undefined;
  iconName?: string | null | undefined;
}

// What it writes. A logo and an icon replace each other.
export interface WorkspacePatch {
  name?: string;
  logoKey?: string | null;
  iconName?: string | null;
}

export function checkedChanges(changes: WorkspaceChanges): WorkspacePatch {
  const { name, logoKey, iconName } = changes;
  const patch: WorkspacePatch = {};
  if (name !== undefined) {
    const trimmed = name?.trim();
    if (!trimmed) throw blankName();
    patch.name = trimmed;
  }
  if (typeof logoKey === "string" && typeof iconName === "string") {
    throw logoAndIcon();
  }
  if (logoKey !== undefined) patch.logoKey = logoKey;
  if (iconName !== undefined) patch.iconName = iconName;
  if (typeof logoKey === "string") {
    if (!isMediaKey(logoKey)) throw logoNotFound();
    patch.iconName = null;
  }
  if (typeof iconName === "string") {
    if (iconName.length > ICON_NAME_MAX || !ICON_NAME.test(iconName)) {
      throw invalidIconName();
    }
    patch.logoKey = null;
  }
  return patch;
}

// A workspace the platform's operators suspended is read-only for everyone.
export const isSuspended = (workspace: { suspendedAt: Date | null }): boolean =>
  workspace.suspendedAt !== null;

// What every write path asks first when it already holds the workspace.
export function assertNotSuspended(workspace: {
  suspendedAt: Date | null;
}): void {
  if (isSuspended(workspace)) throw suspended();
}
