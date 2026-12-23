import type { Mailer } from "@softistx/mail";
import { createRedisDispatcher } from "@softistx/notify/redis";
import type { Identity } from "../core/identity";
import type { Translations } from "../core/translations/translations.load";
import {
  createNoticeCentre,
  type NoticeCentre,
  type NoticeCentreDeps,
} from "../modules/notifications/public";
import { connection } from "./db";
import { env } from "./env";
import { lazyMailer } from "./mailer";
import { appRedis } from "./redis";

export interface NoticeOptions {
  mailer?: Mailer;
  translations?: Translations;
  push?: NoticeCentreDeps["push"];
}

// The notice centre an app or the worker runs: over the identity (recipients'
// addresses and languages), the translations (the texts) and the notify
// queues. With no Redis (specs, a bare dev server) a notice is delivered at
// once and a failure is only logged. Specs hand their own mailer.
export function noticesOf(
  identity: Identity,
  options: NoticeOptions,
): NoticeCentre {
  const { mailer, translations, push } = options;
  const deliver =
    mailer === undefined ? appRedis?.queues.notifyDeliver : undefined;
  return createNoticeCentre({
    db: connection.client.db(env.MONGO_CORE_DATABASE),
    accounts: identity.accounts,
    text: (language, key, params) =>
      translations ? translations.text(language, key, params) : key,
    mailer: mailer ?? lazyMailer(),
    from: env.MAIL_FROM,
    // @softistx/notify takes an https origin only; production's is one.
    baseUrl: new URL(env.UI_ORIGIN).origin.replace(/^http:/, "https:"),
    ...(deliver && { dispatcher: createRedisDispatcher({ deliver }) }),
    ...(push && { push }),
  });
}
