import type { WorkspaceRole } from "../../members";
import type { Workspace } from "../services";

export const view = (workspace: Workspace, myRole: WorkspaceRole) => ({
  id: workspace.id,
  slug: workspace.slug,
  name: workspace.name,
  logoKey: workspace.logoKey,
  iconName: workspace.iconName,
  myRole,
  createdAt: workspace.createdAt,
  suspendedAt: workspace.suspendedAt,
});
