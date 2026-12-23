import type { Mailer } from "@softistx/mail";
import type { Dispatcher } from "@softistx/notify";
import { connection } from "@/config/db";
import { env } from "@/config/env";
import { tenancy } from "@/config/tenancy";
import type { Account } from "@/core/identity";
import { notificationsMongo } from "@/modules/notifications/models";
import { createNoticeCentre } from "@/modules/notifications/services";
import { recipientOf } from "@/modules/notifications/utils";

// A notice centre over the test database, fake accounts (their locale chosen
// per account), a text that shows the language it was asked in, and a mailer
// that keeps the mails.
export function noticeFixture(
  options: {
    locales?: Record<string, "en" | "fr">;
    dispatcher?: Dispatcher;
  } = {},
) {
  const sent: { to: string; subject: string }[] = [];
  const logs: string[] = [];
  const failing = { on: false };
  const accounts = {
    byIds: async (ids: readonly string[]) =>
      ids.map(
        (accountId): Account => ({
          accountId,
          email: `${accountId}@storix.test`,
          name: `Name of ${accountId}`,
          locale: options.locales?.[accountId] ?? "en",
          emailVerified: true,
        }),
      ),
  };
  const mailer = {
    send: async (mail: { to: string; subject: string }) => {
      if (failing.on) throw new Error("provider down");
      sent.push({ to: String(mail.to), subject: mail.subject });
    },
  } as unknown as Mailer;
  const centre = createNoticeCentre({
    db: connection.client.db(env.MONGO_CORE_DATABASE),
    accounts,
    text: (language, key) => `${language}:${key}`,
    mailer,
    from: "no-reply@storix.test",
    baseUrl: "https://app.storix.test",
    log: (message) => logs.push(message),
    ...(options.dispatcher && { dispatcher: options.dispatcher }),
  });
  return { centre, accounts, sent, logs, failing };
}

// The stored rows of an account, their data included.
export const storedNotices = (accountId: string) =>
  notificationsMongo(tenancy.core)
    .db.notifyNotices.raw.find(recipientOf(accountId))
    .toArray();
