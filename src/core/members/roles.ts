// The workspace roles, highest first (plan §3.6): OWNER (everything, the only role
// that makes or changes an owner), ADMIN (members, teams, settings, client apps, audit, storage) and
// MEMBER (own files and what is shared with them). The names are stored as
// they are; `src/config/access.ts` builds the permission matrix over them.
export const workspaceRoles = ["OWNER", "ADMIN", "MEMBER"] as const;

export type WorkspaceRole = (typeof workspaceRoles)[number];
