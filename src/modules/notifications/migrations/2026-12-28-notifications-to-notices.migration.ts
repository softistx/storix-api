import { defineMigration } from "@softistx/mongo/migrations";
import { notifyNotices, notifyPreferences } from "@softistx/notify-mongo";
import { ObjectId } from "mongodb";
import {
  noticeOf,
  type OldMails,
  type OldNotice,
  preferenceOf,
} from "./legacy-rows.utils";

const BATCH = 500;

type Upsert = { _id: string } & Record<string, unknown>;

// Carries the notification rows and the mail preferences to the collections of
// @softistx/notify. Inserts only, so a second run writes nothing and a notice
// read or a preference changed since is kept. The old collections stay.
export const notificationsToNotices = defineMigration({
  id: "2026-12-28-notifications-to-notices",
  // Idempotent, and too large for one transaction.
  transaction: false,
  async up({ db }) {
    const names = new Map<string, string | undefined>();
    const nameOf = async (collection: string, id: unknown) => {
      if (!id) return undefined;
      const key = `${collection}/${id}`;
      if (!names.has(key)) {
        const found = await db
          .collection<{
            _id: unknown;
            name?: string;
            fields?: { name?: string };
          }>(collection)
          .findOne({ _id: id });
        names.set(key, found?.name ?? found?.fields?.name);
      }
      return names.get(key);
    };

    const copy = async <Row>(
      from: string,
      to: string,
      documentOf: (row: Row) => Promise<Upsert>,
      filter: Record<string, unknown> = {},
    ) => {
      const target = db.collection<Upsert>(to);
      let batch: Upsert[] = [];
      const write = async () => {
        if (batch.length === 0) return;
        await target.bulkWrite(
          batch.map(({ _id, ...document }) => ({
            updateOne: {
              filter: { _id },
              update: { $setOnInsert: document },
              upsert: true,
            },
          })),
          { ordered: false },
        );
        batch = [];
      };
      for await (const row of db
        .collection(from)
        .find(filter)
        .sort({ _id: 1 })) {
        batch.push(await documentOf(row as Row));
        if (batch.length === BATCH) await write();
      }
      await write();
    };

    await copy("notifications", notifyNotices.name, async (row: OldNotice) =>
      noticeOf(row, {
        seq: new ObjectId(),
        workspace: await nameOf("workspaces", row.workspaceId),
        actor: await nameOf("users", row.actorId),
      }),
    );
    await copy(
      "mailPreferences",
      notifyPreferences.name,
      async (row: OldMails) => preferenceOf(row),
      { mails: false },
    );
  },
  // The notices stay: the old collections were never touched.
  async down() {},
});
