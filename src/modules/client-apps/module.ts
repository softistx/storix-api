import { defineModule } from "@softistx/alxia-modules";
import {
  clientBindings,
  clientApps as codes,
  scopedTokens,
} from "@/core/clients";
import typeDefs from "./client-apps.graphqls" with { type: "text" };
import { clientAppsResolvers } from "./client-apps.resolver";
import tokenTypeDefs from "./tokens.graphqls" with { type: "text" };

// Machine clients bound to a workspace (plan §3.7). The bindings and the guard
// of their requests are the kernel's (src/core/clients, src/http); this module
// is the admin's surface, and the scoped tokens an app mints. Owns `clients:manage` (OWNER, ADMIN).
export const clientAppsModule = defineModule({
  name: "client-apps",
  dependsOn: ["members", "workspaces", "audit", "nodes"],
  coreCollections: { clientBindings },
  codes: [...codes, ...scopedTokens],
  permissions: ["clients:manage"],
  defaultGrants: { ADMIN: ["clients:manage"] },
  typeDefs: [typeDefs, tokenTypeDefs],
  resolvers: clientAppsResolvers,
});
