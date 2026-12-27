import type { Plan } from "@/core/workspaces";

export interface WorkspaceListFilter {
  status?: "PROVISIONING" | "ACTIVE" | "ARCHIVED" | null | undefined;
  suspended?: boolean | null | undefined;
  plan?: Plan | null | undefined;
}

const STATUS_OF = {
  PROVISIONING: "provisioning",
  ACTIVE: "active",
  ARCHIVED: "archived",
} as const;

// The stored filter of the console's workspace list.
export function workspaceFilterOf(filter: WorkspaceListFilter) {
  return {
    ...(filter.status && { status: STATUS_OF[filter.status] }),
    ...(typeof filter.suspended === "boolean" && {
      suspendedAt: filter.suspended ? { $ne: null } : null,
    }),
    ...(filter.plan && { plan: filter.plan }),
  };
}
