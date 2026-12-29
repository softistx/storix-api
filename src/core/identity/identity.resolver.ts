import type { Resolvers } from "@/generated/graphql/resolvers";
import { pictureVersionOfAccount } from "./data-loaders/picture-version.data-loader";
import { viewerOf } from "./utils";

// Who is calling. Signing in, passwords, second factors and sessions are the
// identity provider's.
export const identityResolvers: Resolvers = {
  Viewer: {
    pictureVersion: (viewer, _, ctx) => pictureVersionOfAccount(viewer.id, ctx),
  },
  Query: {
    viewer: (_, __, ctx) => (ctx.viewer ? viewerOf(ctx.viewer) : null),
  },
};
