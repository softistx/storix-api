import { defineModule } from "@softistx/alxia-modules";
import type { RemovalListener } from "@/core/members";
import type { Resolvers } from "@/generated/graphql/resolvers";
import { links as codes } from "./links.errors";
import typeDefs from "./links.graphqls" with { type: "text" };
import { linksResolvers } from "./links.resolver";
import visitorTypeDefs from "./links.visitor.graphqls" with { type: "text" };
import { linksVisitorResolvers } from "./links.visitor.resolver";
import { linkIndex, links } from "./models";
import { revokeLinksOf } from "./services";

// Annotated: an inferred spread would make the module's type depend on the
// generated resolver types, which depend on it.
const resolvers: Resolvers = {
  ...linksResolvers,
  Query: { ...linksResolvers.Query, ...linksVisitorResolvers.Query },
  Mutation: { ...linksResolvers.Mutation, ...linksVisitorResolvers.Mutation },
};

// The share links of folders and files (plan §3.8): made, listed, re-issued and
// revoked by signed-in members, and opened by whoever holds a token (the
// visitor side: links.visitor.*). Only a token's hash is stored.
export const linksModule = defineModule({
  name: "links",
  dependsOn: [
    "members",
    "workspaces",
    "audit",
    "storage",
    "shares",
    "nodes",
    "files",
  ],
  collections: { links },
  coreCollections: { linkIndex },
  codes,
  typeDefs: [typeDefs, visitorTypeDefs],
  resolvers,
});

// The app's wiring (src/config/wiring.ts) hands it to the members kernel: the
// links a member made or re-issued end when they leave the workspace.
export const linksOnRemoved: RemovalListener = (scope, removal) =>
  revokeLinksOf(scope.mongo, scope.core, {
    workspaceId: scope.tenant.id,
    accountId: removal.accountId,
  });
