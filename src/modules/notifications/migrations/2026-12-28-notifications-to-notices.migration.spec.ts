import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { defineMongo, openMongo } from "@softistx/mongo";
import { migrate } from "@softistx/mongo/migrations";
import {
  createNoticeStore,
  noticeCollections,
  notifyNotices,
  notifyPreferences,
  notifyPushSubscriptions,
} from "@softistx/notify-mongo";
import { type Db, ObjectId } from "mongodb";
import { connection } from "@/config/db";
import { notificationsToNotices } from "./2026-12-28-notifications-to-notices.migration";

const workspaceId = new ObjectId();
const unreadId = new ObjectId();
const readId = new ObjectId();
const readAt = new Date("2026-02-01T00:00:00Z");
const collections = {
  notifyNotices,
  notifyPreferences,
  notifyPushSubscriptions,
};

let db: Db;

const run = () => migrate(db, [notificationsToNotices]);
const raw = (name: string) =>
  db.collection<{ _id: string; readAt?: Date | null }>(name);
const me = { iss: "storix", sub: "a1" };

beforeAll(async () => {
  expect(noticeCollections).toHaveLength(3);
  const database = `notices_spec_${crypto.randomUUID().slice(0, 8)}`;
  const core = await openMongo(
    defineMongo({ client: connection.client, database, collections }),
  );
  await core.sync();
  db = connection.client.db(database);
  await raw("workspaces").insertOne({
    _id: workspaceId,
    name: "Team",
  } as never);
  await raw("users").insertOne({ _id: "a2", fields: { name: "Ann" } } as never);
  await raw("notifications").insertMany([
    {
      _id: unreadId,
      accountId: "a1",
      workspaceId,
      kind: "SHARED",
      actorId: "a2",
      nodeId: new ObjectId(),
      nodeName: "Plan",
      role: "VIEWER",
      readAt: null,
      createdAt: new Date("2026-01-02T00:00:00Z"),
    },
    {
      _id: readId,
      accountId: "a1",
      workspaceId,
      kind: "QUOTA_THRESHOLD",
      percent: 95,
      readAt,
      createdAt: new Date("2026-01-03T00:00:00Z"),
    },
  ] as never[]);
  await raw("mailPreferences").insertMany([
    { _id: new ObjectId(), accountId: "a1", mails: false },
    { _id: new ObjectId(), accountId: "a3", mails: true },
  ] as never[]);
});

afterAll(async () => {
  await db.dropDatabase();
});

describe("notifications to notices", () => {
  test("carries the rows with their read state, and the mails turned off", async () => {
    await run();

    const store = createNoticeStore(db);
    const page = await store.listNotices(me, { first: 10 });
    expect(page.map((notice) => notice.id)).toEqual([
      readId.toHexString(),
      unreadId.toHexString(),
    ]);
    expect(page.map((notice) => notice.readAt)).toEqual([readAt, null]);
    expect(page[1]?.data).toMatchObject({ workspace: "Team", actor: "Ann" });

    const preferences = await raw(notifyPreferences.name).find().toArray();
    expect(preferences.map((row) => row._id)).toEqual(['["storix","a1"]']);
  });

  test("runs twice without writing again, and keeps the old rows", async () => {
    await raw(notifyNotices.name).updateOne(
      { _id: unreadId.toHexString() },
      { $set: { readAt } },
    );
    // The ledger would skip it: the step itself is run again.
    await notificationsToNotices.up({ db } as never);

    expect(await raw(notifyNotices.name).countDocuments()).toBe(2);
    expect(
      await raw(notifyNotices.name).findOne({ _id: unreadId.toHexString() }),
    ).toMatchObject({ readAt });
    expect(await raw("notifications").countDocuments()).toBe(2);
    expect(await raw("mailPreferences").countDocuments()).toBe(2);
  });
});
