import type { Notice, Notify } from "@softistx/notify";
import type {
  NotificationChannel,
  NotificationPreferenceInput,
} from "@/generated/graphql/resolvers";
import { type NoticeType, noticeTypes } from "../notifications.catalogue";

type Connection = Awaited<ReturnType<Notify["notices"]["list"]>>;
type Preferences = Awaited<ReturnType<Notify["preferences"]["get"]>>;
type Data = Notice["data"];
type Change = Parameters<Notify["preferences"]["update"]>[1];

const channels = {
  IN_APP: "inApp",
  PUSH: "push",
  MAIL: "mail",
} as const;

const textOf = (value: unknown) => (typeof value === "string" ? value : null);

// What the web UI reads of a notice's data: strings only.
const subjectOf = (data: Data = {}) => ({
  workspaceId: textOf(data["workspaceId"]),
  workspaceName: textOf(data["workspace"]),
  nodeId: textOf(data["nodeId"]),
  nodeName: textOf(data["node"]),
});

// The package's page as the GraphQL connection: a notice's id is its cursor.
export const connectionView = (
  connection: Connection,
  data: ReadonlyMap<string, Data>,
) => ({
  edges: connection.items.map((item) => ({
    cursor: item.id,
    node: { ...item, ...subjectOf(data.get(item.id)) },
  })),
  pageInfo: connection.pageInfo,
  unreadCount: connection.unreadCount,
  seenUpTo: connection.seenUpTo,
});

// One row per type and channel.
export const preferencesView = (preferences: Preferences) => ({
  preferences: noticeTypes.flatMap((type) =>
    Object.entries(channels).map(([channel, id]) => ({
      type,
      channel: channel as NotificationChannel,
      enabled: preferences.value[type]?.[id] ?? false,
    })),
  ),
  showPreviews: preferences.showPreviews,
  push: preferences.push,
});

// The rows of an update as the package takes them; `undefined` for a type this
// app does not have.
export function changeOf(
  rows: readonly NotificationPreferenceInput[],
): Change["value"] | undefined {
  const value: Partial<Record<NoticeType, Record<string, boolean>>> = {};
  for (const { type, channel, enabled } of rows) {
    if (!(noticeTypes as string[]).includes(type)) return undefined;
    const of = value[type as NoticeType] ?? {};
    value[type as NoticeType] = of;
    of[channels[channel]] = enabled;
  }
  return value;
}
