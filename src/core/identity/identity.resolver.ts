import type { Resolvers } from "@/generated/graphql/resolvers";
import { viewerOf } from "./utils";

// Who is calling. Signing in, passwords, second factors and sessions are the
// identity provider's.
export const identityResolvers: Resolvers = {
  Query: {
    viewer: (_, __, ctx) => (ctx.viewer ? viewerOf(ctx.viewer) : null),
  },
};
