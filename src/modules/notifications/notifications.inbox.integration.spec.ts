import { describe, expect, test } from "bun:test";
import { roleArea } from "../../../test/roles.harness";
import { SHARE } from "../../../test/shares.harness";

const LIST = `query($first: Int!, $after: String, $unread: Boolean!) { notices(first: $first, after: $after, unread: $unread) { unreadCount pageInfo { endCursor hasNextPage } edges { cursor node { id type title href readAt } } } }`;
const READ = `mutation($ids: [ID!]) { markNoticesRead(ids: $ids) }`;
const PREFS = `{ notificationPreferences { showPreviews preferences { type channel enabled } push { available publicKey } } }`;
const SET_PREFS = `mutation($preferences: [NotificationPreferenceInput!], $showPreviews: Boolean) { updateNotificationPreferences(preferences: $preferences, showPreviews: $showPreviews) { showPreviews preferences { type channel enabled } } }`;
const SUBSCRIBE = `mutation($subscription: PushSubscriptionInput!) { subscribePush(subscription: $subscription) { id } }`;
const UNSUBSCRIBE = `mutation($endpoint: String!) { unsubscribePush(endpoint: $endpoint) }`;

const SUBSCRIPTION = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  keys: { p256dh: "key", auth: "auth" },
};

// A guest the owner shared three folders with, and another account with one.
async function inbox() {
  const a = await roleArea();
  const guest = await a.w.join(a.workspace, "MEMBER");
  const other = await a.w.join(a.workspace, "MEMBER");
  const give = async (to: typeof guest, name: string) => {
    const folder = await a.owner.folder(a.root.id, name);
    const done = await a.w.send(a.workspace.owner, SHARE, {
      workspace: a.workspace.id,
      variables: {
        id: folder.id,
        principal: { type: "MEMBER", id: to.memberId },
        role: "VIEWER",
      },
    });
    expect(done.errors).toBeUndefined();
  };
  await give(guest, "One");
  await give(guest, "Two");
  await give(guest, "Three");
  await give(other, "Theirs");
  const ask = (
    who: typeof guest,
    query: string,
    variables?: Record<string, unknown>,
  ) => a.w.send(who.user, query, variables && { variables });
  const unread = async (who: typeof guest) =>
    (await ask(who, LIST, { first: 10, unread: false })).data?.["notices"]
      .unreadCount as number;
  return { a, guest, other, ask, unread };
}

describe("the notices over GraphQL", () => {
  test("every operation refuses a caller with no session", async () => {
    const { a } = await inbox();
    const operations: [string, Record<string, unknown>?][] = [
      [LIST, { first: 5, unread: false }],
      [PREFS],
      [READ, {}],
      [SET_PREFS, { showPreviews: true }],
      [SUBSCRIBE, { subscription: SUBSCRIPTION }],
      [UNSUBSCRIBE, { endpoint: SUBSCRIPTION.endpoint }],
    ];
    for (const [query, variables] of operations) {
      const result = await a.w.send(null, query, variables && { variables });
      expect(a.w.codeOf(result)).toBe("auth.errors.unauthenticated");
    }
  });

  test("lists the caller's own notices with a cursor", async () => {
    const { guest, ask } = await inbox();
    const first = await ask(guest, LIST, { first: 2, unread: false });
    const page = first.data?.["notices"];
    expect(page.edges).toHaveLength(2);
    expect(page.unreadCount).toBe(3);
    expect(page.pageInfo.hasNextPage).toBe(true);
    expect(page.edges[0].node).toMatchObject({
      type: "share",
      title: "notifications.mail.shared.subject",
      readAt: null,
    });
    const next = await ask(guest, LIST, {
      first: 2,
      after: page.pageInfo.endCursor,
      unread: false,
    });
    expect(next.data?.["notices"].edges).toHaveLength(1);
    expect(next.data?.["notices"].pageInfo.hasNextPage).toBe(false);
  });

  test("marking read counts what changed and never touches another account", async () => {
    const { guest, other, ask, unread } = await inbox();
    const list = await ask(guest, LIST, { first: 10, unread: false });
    const id = list.data?.["notices"].edges[0].node.id as string;
    const mark = async (who: typeof guest, ids?: string[]) =>
      (await ask(who, READ, { ids })).data?.["markNoticesRead"] as number;

    expect(await mark(other, [id])).toBe(0);
    expect(await mark(guest, [id])).toBe(1);
    expect(await mark(guest, [])).toBe(0);
    expect(await unread(guest)).toBe(2);
    const left = await ask(guest, LIST, { first: 10, unread: true });
    expect(left.data?.["notices"].edges).toHaveLength(2);
    expect(await mark(guest)).toBe(2);
    expect(await unread(guest)).toBe(0);
    expect(await unread(other)).toBe(1);
  });

  test("preferences are on by default, previews off, and set per account", async () => {
    const { guest, other, ask } = await inbox();
    const prefs = async (who: typeof guest) =>
      (await ask(who, PREFS)).data?.["notificationPreferences"];
    const before = await prefs(guest);
    expect(before.showPreviews).toBe(false);
    expect(before.push).toEqual({ available: false, publicKey: null });
    expect(before.preferences).toHaveLength(12);
    expect(
      before.preferences.every((row: { enabled: boolean }) => row.enabled),
    ).toBe(true);

    await ask(guest, SET_PREFS, {
      preferences: [{ type: "share", channel: "MAIL", enabled: false }],
      showPreviews: true,
    });
    const after = await prefs(guest);
    expect(after.showPreviews).toBe(true);
    expect(
      after.preferences.filter((row: { enabled: boolean }) => !row.enabled),
    ).toEqual([{ type: "share", channel: "MAIL", enabled: false }]);
    expect((await prefs(other)).showPreviews).toBe(false);
  });

  test("a preference of an unknown type is refused", async () => {
    const { a, guest, ask } = await inbox();
    const result = await ask(guest, SET_PREFS, {
      preferences: [{ type: "nope", channel: "MAIL", enabled: false }],
    });
    expect(a.w.codeOf(result)).toBe("validation.errors.invalid-input");
  });

  test("without a key pair subscribing is push-unavailable and unsubscribing finds nothing", async () => {
    const { a, guest, ask } = await inbox();
    const refused = await ask(guest, SUBSCRIBE, { subscription: SUBSCRIPTION });
    expect(a.w.codeOf(refused)).toBe("notifications.errors.push-unavailable");
    const gone = await ask(guest, UNSUBSCRIBE, {
      endpoint: SUBSCRIPTION.endpoint,
    });
    expect(gone.data?.["unsubscribePush"]).toBe(false);
  });

  test("a page is bounded", async () => {
    const { a, guest, ask } = await inbox();
    const result = await ask(guest, LIST, { first: 51, unread: false });
    expect(result.errors).toBeDefined();
    expect(a.w.codeOf(result)).toBeDefined();
  });
});
