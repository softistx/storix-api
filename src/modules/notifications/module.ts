import { defineModule } from "@softistx/alxia-modules";
import {
  notifyNotices,
  notifyPreferences,
  notifyPushSubscriptions,
} from "@softistx/notify-mongo";
import type { RemovalListener } from "@/core/members";
import { notificationsToNotices } from "./migrations";
import { notificationsMongo, quotaMarks } from "./models";
import { notifications as codes } from "./notifications.errors";
import typeDefs from "./notifications.graphqls" with { type: "text" };
import { notificationsResolvers } from "./notifications.resolver";
import { dropWorkspaceNotices } from "./services";

// The notices of an account (@softistx/notify): in-app, Web Push and mail by
// the account's preferences. The collections live in the core database: the
// notices span the account's workspaces. The events (a share, a role change,
// a quota threshold) arrive through the `Notify` port of `src/core/notify`,
// which the app builds from this module's `Notifier`; nothing imports this
// module but the app.
export const notificationsModule = defineModule({
  name: "notifications",
  dependsOn: ["identity", "members", "teams", "workspaces"],
  coreCollections: {
    notifyNotices,
    notifyPreferences,
    notifyPushSubscriptions,
    quotaMarks,
  },
  coreMigrations: [notificationsToNotices],
  codes,
  typeDefs: [typeDefs],
  resolvers: notificationsResolvers,
});

// The app's wiring (src/config/wiring.ts) hands it to the members kernel: an
// account that left a workspace keeps none of that workspace's notices.
export const notificationsOnRemoved: RemovalListener = (scope, removal) =>
  dropWorkspaceNotices(
    notificationsMongo(scope.core),
    removal.accountId,
    removal.workspaceId,
  );
