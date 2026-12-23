import type { Resolvers } from "@/generated/graphql/resolvers";
import { invalidInput } from "@/i18n/fail";
import { refusalOf } from "./notifications.errors";
import {
  changeOf,
  connectionView,
  preferencesView,
  viewerRecipient,
} from "./utils";

// The notices are the caller's own, across workspaces: a session and no
// workspace header, and every read and write is filtered by the caller's
// account, so there is no other account's notice to refuse.
export const notificationsResolvers: Resolvers = {
  Query: {
    notices: async (_, { first, after, unread }, ctx) => {
      const recipient = viewerRecipient(ctx);
      const page = await ctx.notices.notices.list(recipient, {
        first,
        unread,
        ...(typeof after === "string" && { after }),
      });
      const ids = page.items.map((item) => item.id);
      return connectionView(page, await ctx.notices.dataOf(recipient, ids));
    },
    notificationPreferences: async (_, __, ctx) =>
      preferencesView(await ctx.notices.preferences.get(viewerRecipient(ctx))),
  },
  Mutation: {
    markNoticesRead: (_, { ids }, ctx) =>
      ctx.notices.markRead(viewerRecipient(ctx), ids ?? "all"),
    subscribePush: async (_, { subscription }, ctx) => {
      const recipient = viewerRecipient(ctx);
      const { endpoint, keys, expirationTime, userAgent } = subscription;
      try {
        return await ctx.notices.subscribePush(recipient, {
          endpoint,
          keys: { p256dh: keys.p256dh, auth: keys.auth },
          expirationTime: expirationTime ?? null,
          ...(typeof userAgent === "string" && { userAgent }),
        });
      } catch (error) {
        throw refusalOf(error);
      }
    },
    unsubscribePush: (_, { endpoint }, ctx) =>
      ctx.notices.unsubscribePush(viewerRecipient(ctx), endpoint),
    updateNotificationPreferences: async (_, args, ctx) => {
      const recipient = viewerRecipient(ctx);
      const value = changeOf(args.preferences ?? []);
      if (value === undefined) {
        throw invalidInput([
          { path: "preferences", code: "validation.errors.invalid" },
        ]);
      }
      return preferencesView(
        await ctx.notices.preferences.update(recipient, {
          value,
          ...(typeof args.showPreviews === "boolean" && {
            showPreviews: args.showPreviews,
          }),
        }),
      );
    },
  },
};
