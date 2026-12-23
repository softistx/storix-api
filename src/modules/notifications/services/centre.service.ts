import type { Mailer } from "@softistx/mail";
import {
  createNotify,
  type Dispatcher,
  type Notice,
  type Notify as NoticeService,
  type NotifyOptions,
  type Recipient,
} from "@softistx/notify";
import { createNoticeStore, notifyNotices } from "@softistx/notify-mongo";
import type { Db } from "mongodb";
import type { Account } from "@/core/identity";
import { catalogue, type NoticeType } from "../notifications.catalogue";
import { noticeMailer, renderNotice, type Translate } from "../utils";

interface StoredData {
  _id: string;
  iss: string;
  sub: string;
  data: Notice["data"];
}

export interface NoticeCentreDeps {
  // The core database.
  db: Db;
  accounts: { byIds(ids: readonly string[]): Promise<Account[]> };
  // A text of the translations in a language.
  text: Translate;
  mailer: Mailer;
  from: string;
  // The web UI's https origin, which a mail's link starts with.
  baseUrl: string;
  // The queues; without them (specs, a bare dev server) a notice is delivered
  // at once.
  dispatcher?: Dispatcher;
  // Web Push, when a VAPID key pair is configured.
  push?: Pick<NotifyOptions, "push" | "checkEndpoint">;
  log?: (message: string) => void;
}

export type NoticeCentre = NoticeService<NoticeType> & {
  // A list's items carry no data: what the caller's notices were made of.
  dataOf(
    recipient: Recipient,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, Notice["data"]>>;
};

// @softistx/notify over this app: the store in the core database, the
// accounts as recipients, the translations as texts and the mailer.
export function createNoticeCentre(deps: NoticeCentreDeps): NoticeCentre {
  const log = deps.log ?? ((message: string) => console.warn(message));
  const inline: Dispatcher = {
    enqueue: async (job) => {
      try {
        await centre.deliver(job);
      } catch (error) {
        log(`notice ${job.noticeId} not delivered: ${String(error)}`);
      }
    },
  };
  const notices = deps.db.collection<StoredData>(notifyNotices.name);
  const dataOf: NoticeCentre["dataOf"] = async ({ iss, sub }, ids) => {
    const rows = await notices
      .find({ _id: { $in: [...ids] }, iss, sub }, { projection: { data: 1 } })
      .toArray();
    return new Map(rows.map((row) => [row._id, row.data]));
  };
  const service = createNotify<NoticeType>({
    catalogue,
    store: createNoticeStore(deps.db),
    dispatcher: deps.dispatcher ?? inline,
    render: (notice, context) => renderNotice(notice, context, deps.text),
    recipients: {
      contact: async ({ sub }) => {
        const [account] = await deps.accounts.byIds([sub]);
        return account
          ? { locale: account.locale, email: account.email, canReceive: true }
          : null;
      },
    },
    mail: noticeMailer(deps.mailer, deps.from),
    baseUrl: deps.baseUrl,
    defaultLocale: "en",
    // The codes and ids only: an endpoint is the user's data.
    onWarning: (warning) => log(`notices: ${warning.code}`),
    ...deps.push,
  });
  const centre: NoticeCentre = Object.assign(service, { dataOf });
  return centre;
}
