import { defineModule } from "@softistx/alxia-modules";
import { clientBindings, clientApps as codes } from "@/core/clients";
import typeDefs from "./client-apps.graphqls" with { type: "text" };
import { clientAppsResolvers } from "./client-apps.resolver";

// Machine clients bound to a workspace (plan §3.7). The bindings and the guard
// of their requests are the kernel's (src/core/clients, src/http); this module
// is the admin's surface. Owns `clients:manage` (OWNER, ADMIN).
export const clientAppsModule = defineModule({
  name: "client-apps",
  dependsOn: ["members", "workspaces", "audit", "nodes"],
  coreCollections: { clientBindings },
  codes,
  permissions: ["clients:manage"],
  defaultGrants: { ADMIN: ["clients:manage"] },
  typeDefs: [typeDefs],
  resolvers: clientAppsResolvers,
});
