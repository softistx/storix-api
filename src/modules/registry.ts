import { type Module, resolveModules } from "@softistx/alxia-modules";
import type { Resolvers } from "@softistx/graxia";
import type { Migration } from "@softistx/mongo/migrations";
import { auditModule } from "../core/audit";
import { identityModule } from "../core/identity/module";
import { invitationsModule } from "../core/invitations";
import { membersModule } from "../core/members";
import { platformModule } from "../core/platform";
import { storageModule } from "../core/storage";
import { system } from "../core/system/module";
import { translationsModule } from "../core/translations/module";
import { workspacesModule } from "../core/workspaces";
import type { Context } from "../http/context";
import { clientAppsModule } from "./client-apps/public";
import { filesModule } from "./files/public";
import { linksModule } from "./links/public";
import { nodesModule } from "./nodes/public";
import { notificationsModule } from "./notifications/public";
import { publicSurfaceModule } from "./public-surface/public";
import { quotasModule } from "./quotas/public";
import { searchModule } from "./search/public";
import { sharesModule } from "./shares/public";
import { teamsModule } from "./teams/public";
import { trashModule } from "./trash/public";
import { usagesModule } from "./usages/public";

// THE list of modules: adding one is one line here. Dependency order is
// computed (`resolveModules`), not written. Each module of the plan's §3.2 is
// added by the slice that builds it.
const registered = [
  system,
  translationsModule,
  auditModule,
  identityModule,
  membersModule,
  workspacesModule,
  platformModule,
  invitationsModule,
  teamsModule,
  sharesModule,
  linksModule,
  notificationsModule,
  nodesModule,
  filesModule,
  trashModule,
  quotasModule,
  storageModule,
  searchModule,
  clientAppsModule,
  publicSurfaceModule,
  usagesModule,
] as const;

export const modules: readonly Module[] = resolveModules(registered);

// The registered manifests with their own types, for the typed handles of the
// databases (`CollectionsOf`, `ModuleHandle`; src/config/db.ts).
declare module "@softistx/alxia-modules" {
  interface Register {
    modules: typeof registered;
    migration: Migration;
    resolvers: Resolvers<Context>;
  }
}
