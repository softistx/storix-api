import { defineModule } from "@softistx/alxia-modules";
import { clavixLinks } from "./clavix-links.model";
import { identity } from "./identity.errors";
import typeDefs from "./identity.graphqls" with { type: "text" };
import { identityResolvers } from "./identity.resolver";
import { clavixLinksBackfill } from "./migrations/2026-12-23-clavix-links-backfill.migration";

// Accounts: sign-up, sign-in, sign-out, password reset, e-mail verification,
// the second factor and step-up, behind the Identity port. The resolvers read
// the port from the request's context (`identity`, src/http/context.ts).
export const identityModule = defineModule({
  name: "identity",
  codes: identity,
  coreCollections: { clavixLinks },
  coreMigrations: [clavixLinksBackfill],
  typeDefs: [typeDefs],
  resolvers: identityResolvers,
});
