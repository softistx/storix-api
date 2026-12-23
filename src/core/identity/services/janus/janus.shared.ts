import type { Clock } from "@softistx/janus";
import type { Account, Locale } from "../../identity.port";

// What the adapter's checks share.
export interface Deps {
  clock: Clock;
}

// A janus account of the `user` type, as far as the adapter reads it.
export interface AccountUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  hasSecondFactor: boolean;
  locale?: Locale | undefined;
}

export const localeOf = (user: { locale?: Locale | undefined }): Locale =>
  user.locale ?? "en";

// A janus account as the port's account.
export const accountOf = (user: AccountUser): Account => ({
  accountId: user.id,
  email: user.email,
  name: user.name,
  locale: localeOf(user),
  emailVerified: user.emailVerified,
});
