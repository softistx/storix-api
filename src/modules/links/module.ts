import { defineModule } from "@softistx/alxia-modules";
import type { RemovalListener } from "@/core/members";
import { links as codes } from "./links.errors";
import typeDefs from "./links.graphqls" with { type: "text" };
import { linksResolvers } from "./links.resolver";
import { linkIndex, links } from "./models";
import { revokeLinksOf } from "./services";

// The share links of folders and files (plan §3.8): made, listed, re-issued and
// revoked by signed-in members. Nothing here is anonymous: opening a link is
// not built yet. Only a token's hash is stored.
export const linksModule = defineModule({
  name: "links",
  dependsOn: ["members", "workspaces", "audit", "shares", "nodes"],
  collections: { links },
  coreCollections: { linkIndex },
  codes,
  typeDefs: [typeDefs],
  resolvers: linksResolvers,
});

// The app's wiring (src/config/wiring.ts) hands it to the members kernel: the
// links a member made or re-issued end when they leave the workspace.
export const linksOnRemoved: RemovalListener = (scope, removal) =>
  revokeLinksOf(scope.mongo, scope.core, {
    workspaceId: scope.tenant.id,
    accountId: removal.accountId,
  });
