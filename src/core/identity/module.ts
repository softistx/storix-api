import { defineModule } from "@softistx/alxia-modules";
import { clavixLinks } from "./clavix-links.model";
import { identity } from "./identity.errors";
import typeDefs from "./identity.graphqls" with { type: "text" };
import { identityResolvers } from "./identity.resolver";
import { clavixLinksBackfill } from "./migrations/2026-12-23-clavix-links-backfill.migration";

// Accounts: who a request is from and the directory of accounts, behind the
// Identity port. The resolvers read the port from the request's context
// (`identity`, src/http/context.ts).
export const identityModule = defineModule({
  name: "identity",
  codes: identity,
  coreCollections: { clavixLinks },
  coreMigrations: [clavixLinksBackfill],
  typeDefs: [typeDefs],
  resolvers: identityResolvers,
});
