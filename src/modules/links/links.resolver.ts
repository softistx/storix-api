import { requireNodeAccess, runsWorkspace } from "@/core/access";
import type { Resolvers } from "@/generated/graphql/resolvers";
import { invalidInput } from "@/i18n/fail";
import {
  encodeCursor,
  roleNodeOf,
  rolesLoadersOf,
} from "@/modules/nodes/public";
import { nodeToShare } from "@/modules/shares/public";
import { linkLoadersOf } from "./data-loaders";
import { linkCaller, linkToChange, linkToRevoke } from "./links.guards";
import { afterOf, linksOf } from "./links.resolver-support";
import {
  createLink,
  listLinks,
  reissueLink,
  revokeLink,
  updateLink,
} from "./services";
import { linkView, recordLink } from "./utils";

export const linksResolvers: Resolvers = {
  Folder: { links: linksOf },
  File: { links: linksOf },
  ShareLink: {
    nodeName: async (link, _, ctx) => {
      await requireNodeAccess(ctx, "nodes:read");
      const node = await (await linkLoadersOf(ctx)).node.load(link.nodeId);
      if (!node) return null;
      if (await runsWorkspace(ctx, "nodes:read")) {
        return node.name;
      }
      const roles = await rolesLoadersOf(ctx);
      return (await roles.roles.load(roleNodeOf(node))) ? node.name : null;
    },
  },
  Query: {
    shareLinks: async (_, { status, first, after }, ctx) => {
      const who = await linkCaller(ctx, "nodes:read");
      // The status is added only when asked, so other cursors keep their scope.
      const cursorScope = [
        `links:${who.stores.workspaceId}:${who.accountId}`,
        ...(status ? [status] : []),
      ].join(":");
      const page = await listLinks(who.stores.database, {
        accountId: who.accountId,
        admin: who.admin,
        status,
        first,
        before: after ? afterOf(cursorScope, after) : null,
      });
      const cursors = page.links.map((link) =>
        encodeCursor(cursorScope, [link._id]),
      );
      return {
        links: page.links.map((link) => linkView(link)),
        pageInfo: {
          startCursor: cursors[0] ?? null,
          endCursor: cursors.at(-1) ?? null,
          hasNextPage: page.more,
          hasPreviousPage: Boolean(after),
        },
      };
    },
  },
  Mutation: {
    createShareLink: async (_, { input }, ctx) => {
      const who = await linkCaller(ctx, "nodes:manage");
      const node = await nodeToShare(
        who.stores.database,
        who.seat,
        input.nodeId,
      );
      const { link, token } = await createLink(who.stores, {
        ...input,
        mode: input.mode ?? "VIEW",
        nodeId: node._id.toHexString(),
        nodeType: node.type,
        accountId: who.accountId,
      });
      await recordLink(who.done, "link.create", node, link);
      return { link: linkView(link), token };
    },
    updateShareLink: async (_, { id, input }, ctx) => {
      if (input.expiresAt === null) {
        throw invalidInput([
          { path: "expiresAt", code: "validation.errors.invalid" },
        ]);
      }
      const who = await linkCaller(ctx, "nodes:manage");
      const found = await linkToChange(who.stores.database, who.seat, id);
      const link = await updateLink(who.stores, {
        link: found.link,
        accountId: who.accountId,
        patch: input,
      });
      await recordLink(who.done, "link.update", found.node, link);
      return linkView(link);
    },
    reissueShareLink: async (_, { id }, ctx) => {
      const who = await linkCaller(ctx, "nodes:manage");
      const found = await linkToChange(who.stores.database, who.seat, id);
      const { link, token } = await reissueLink(who.stores, {
        link: found.link,
        accountId: who.accountId,
      });
      await recordLink(who.done, "link.reissue", found.node, link);
      return { link: linkView(link), token };
    },
    revokeShareLink: async (_, { id }, ctx) => {
      const who = await linkCaller(ctx, "nodes:manage");
      const found = await linkToRevoke(who.stores.database, who, id);
      const { link, ended } = await revokeLink(who.stores, {
        link: found.link,
        accountId: who.accountId,
      });
      if (ended) await recordLink(who.done, "link.revoke", found.node, link);
      return linkView(link);
    },
  },
};
