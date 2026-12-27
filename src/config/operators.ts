import { createOperators, createPlatformLog } from "@softistx/alxia-operators";
import type { Mailer } from "@softistx/mail";
import type { Db, MongoClient } from "mongodb";
import {
  type ClavixLinks,
  clavixLinksMongo,
  type Identity,
} from "../core/identity";
import type { PlatformOperators } from "../core/platform";
import { operatorInvitationMail } from "../core/platform/platform.mail";
import type { Translations } from "../core/translations/translations.load";
import { connection, core } from "./db";
import { clavix, env } from "./env";
import { lazyMailer } from "./mailer";

export interface OperatorsDeps {
  client: MongoClient;
  // The database of the operators, their invitations and the platform log.
  db: Db;
  accounts: Identity["accounts"];
  links: ClavixLinks;
  // The identity provider's issuer; `undefined` while none is configured, and
  // then no account is found by its address.
  issuer: string | undefined;
  mailer: Mailer;
  translations: Translations | undefined;
  uiOrigin: string;
  mailFrom: string;
  background: (task: () => Promise<void>) => void | Promise<void>;
  clock: () => Date;
}

// The platform's operators and their log, over `@softistx/alxia-operators`.
export function createPlatformOperators(
  deps: OperatorsDeps,
): PlatformOperators {
  const log = createPlatformLog({ db: deps.db, clock: deps.clock });
  const translate = (
    language: string,
    key: string,
    params?: Record<string, string | number>,
  ) => deps.translations?.text(language, key, params) ?? key;

  const operators = createOperators({
    client: deps.client,
    db: deps.db,
    audit: log,
    clock: deps.clock,
    background: deps.background,
    accounts: {
      // Through the link of the provider's account to ours.
      async active(key) {
        const accountId = await deps.links.find(key);
        return accountId ? deps.accounts.isActive(accountId) : false;
      },
      async findByEmail(email) {
        const account = await deps.accounts.byEmail(email);
        if (!account || deps.issuer === undefined) return null;
        const [subject] = await deps.links.subjectsOf(
          deps.issuer,
          account.accountId,
        );
        if (subject === undefined) return null;
        const { emailVerified, name } = account;
        return {
          issuer: deps.issuer,
          subject,
          email: account.email,
          emailVerified,
          name,
        };
      },
    },
    mail: {
      async invitation(message) {
        const invitee = await deps.accounts.byEmail(message.email);
        await deps.mailer.send(
          operatorInvitationMail(message, {
            language: invitee?.locale ?? "en",
            translate,
            uiOrigin: deps.uiOrigin,
            from: deps.mailFrom,
          }),
        );
      },
      // By id and error name only: never the address or the token.
      failed({ invitationId, error }) {
        console.warn(`operator invitation ${invitationId} not sent: ${error}`);
      },
    },
  });
  return { ...operators, log };
}

// The server's operators, over the core database. Without the CLAVIX_*
// settings nobody can sign in, so nobody is an operator.
export function operatorsOf(
  identity: Identity,
  options: { mailer?: Mailer; translations?: Translations },
): PlatformOperators {
  return createPlatformOperators({
    client: connection.client,
    db: connection.client.db(env.MONGO_CORE_DATABASE),
    accounts: identity.accounts,
    links: clavixLinksMongo(core),
    issuer: clavix?.issuer,
    mailer: options.mailer ?? lazyMailer(),
    translations: options.translations,
    uiOrigin: env.UI_ORIGIN,
    mailFrom: env.MAIL_FROM,
    background: (task) => {
      void task();
    },
    clock: () => new Date(),
  });
}
