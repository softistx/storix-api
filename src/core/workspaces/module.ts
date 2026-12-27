import { defineModule } from "@softistx/alxia-modules";
import { ai } from "./ai.errors";
import { workspacesQuota } from "./migrations/2026-11-20-workspaces-quota.migration";
import { workspacesSettings } from "./migrations/2026-11-21-workspaces-settings.migration";
import { workspacesLinkPolicy } from "./migrations/2026-12-30-workspaces-link-policy.migration";
import { workspacesAiSettings } from "./migrations/2027-01-07-workspaces-ai-settings.migration";
import { workspacesSuspension } from "./migrations/2027-01-08-workspaces-suspension.migration";
import { workspacesIcon } from "./migrations/2027-01-09-workspaces-icon.migration";
import { workspaces } from "./models/workspaces.model";
import { workspaces as codes } from "./workspaces.errors";
import typeDefs from "./workspaces.graphqls" with { type: "text" };
import { workspacesResolvers } from "./workspaces.resolver";

// The tenant: a workspace, with its own database. Anyone signed in creates one
// and becomes its OWNER; every other module's data lives in the workspace's
// database, reached through the request's scope (src/config/tenancy.ts).
export const workspacesModule = defineModule({
  name: "workspaces",
  dependsOn: ["identity", "members", "audit"],
  coreCollections: { workspaces },
  coreMigrations: [
    workspacesQuota,
    workspacesSettings,
    workspacesLinkPolicy,
    workspacesAiSettings,
    workspacesSuspension,
    workspacesIcon,
  ],
  codes: [...codes, ...ai],
  permissions: ["workspace:read", "workspace:manage"],
  defaultGrants: {
    ADMIN: ["workspace:read", "workspace:manage"],
    MEMBER: ["workspace:read"],
  },
  typeDefs: [typeDefs],
  resolvers: workspacesResolvers,
});
