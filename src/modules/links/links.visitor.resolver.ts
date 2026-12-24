import type { Resolvers } from "@/generated/graphql/resolvers";
import { invalidInput } from "@/i18n/fail";
import { checkName } from "@/modules/nodes/public";
import { visitDepsOf, visitorOf } from "./links.visitor.support";
import { addDroppedFile, browseLink, openLink, publicLink } from "./services";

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
    addDroppedFile: (_, { token, key, name }, ctx) => {
      const checked = checkName(name);
      if ("issue" in checked) {
        throw invalidInput([
          {
            path: "name",
            code: checked.issue,
            ...(checked.issue === "validation.errors.too-short" && {
              params: { min: 1 },
            }),
          },
        ]);
      }
      return addDroppedFile(
        {
          ...visitDepsOf(ctx),
          bucket: ctx.media,
          renditions: ctx.renditions,
          extraction: ctx.extraction,
          auditor: ctx.audit,
          notify: ctx.notify,
        },
        {
          token,
          grant: visitorOf(ctx, token).grant,
          key,
          name: checked.name,
        },
      );
    },
    openShareLink: (_, { token, password }, ctx) =>
      openLink(
        { ...visitDepsOf(ctx), hasher: ctx.identity.hasher },
        { ...visitorOf(ctx, token), password: password ?? null },
      ),
  },
};
