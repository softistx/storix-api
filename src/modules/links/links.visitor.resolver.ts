import type { Resolvers } from "@/generated/graphql/resolvers";
import { visitDepsOf, visitorOf } from "./links.visitor.support";
import { browseLink, openLink, publicLink } from "./services";

// The anonymous side of the share links: no guard, the token and the grant are
// the whole right (docs/development.md, "Share links").
export const linksVisitorResolvers: Resolvers = {
  Query: {
    shareLink: (_, { token }, ctx) =>
      publicLink(visitDepsOf(ctx), visitorOf(ctx, token)),
    linkNodes: (_, { token, parentId, first, after }, ctx) =>
      browseLink(visitDepsOf(ctx), {
        token,
        grant: visitorOf(ctx, token).grant,
        parentId,
        first,
        after,
      }),
  },
  Mutation: {
    openShareLink: (_, { token, password }, ctx) =>
      openLink(
        { ...visitDepsOf(ctx), hasher: ctx.identity.hasher },
        { ...visitorOf(ctx, token), password: password ?? null },
      ),
  },
};
