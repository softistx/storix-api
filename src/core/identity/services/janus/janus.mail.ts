import type { Clock, UserEvent } from "@softistx/janus";
import { type JanusMail, janusMail } from "@softistx/janus-mail";
import type { Mailer } from "@softistx/mail";
import type { Accounts } from "./janus.accounts";

export type Mail = JanusMail<"en" | "fr">;

// The brand of the mails: the name in the footer and the button colour,
// janus-mail nudging it to AA in light and dark.
export const mailBrand = { name: "storix", color: "#0e7490" };

// The links janus-mail asks for. No flow of this API mails a token now:
// `secureAccount` is the one a notice carries.
export function mailLinks(uiOrigin: string) {
  const at = (path: string, token?: string) =>
    token === undefined
      ? `${uiOrigin}${path}`
      : `${uiOrigin}${path}?token=${encodeURIComponent(token)}`;
  return {
    resetPassword: (token: string) => at("/auth/reset-password", token),
    verifyEmail: (token: string) => at("/auth/verify-email", token),
    secureAccount: () => at("/account/security"),
    getStarted: () => at("/"),
  };
}

// janus-mail over the app's mailer. English is the product's language, so it
// is the fallback of a mail whose recipient names none.
export function createMail(options: {
  mailer: Mailer;
  from: { name: string; address: string };
  uiOrigin: string;
  clock: Clock;
}): Mail {
  const links = mailLinks(options.uiOrigin);
  return janusMail({
    mailer: options.mailer,
    from: options.from,
    brand: mailBrand,
    fallbackLocale: "en",
    clock: options.clock,
    links,
  });
}

// The security notices: a provider sign-in that proves an address first drops
// the password and second factor set before the proof, and janus says so. A
// notice that fails fails no flow (janus logs it). `accounts` is read when an
// event arrives, since janus is built with this handler.
export const securityNotices =
  (mail: Mail, accounts: () => Accounts) => async (event: UserEvent) => {
    const notices = {
      "user.passwordChanged": mail.passwordChanged,
      "user.secondFactorDisabled": mail.twoFactorDisabled,
    } as const;
    if (!(event.type in notices)) return;
    // A first password is not a change to warn about.
    if (event.type === "user.passwordChanged" && event.first) return;
    const user = await accounts().user.get(event.userId);
    await notices[event.type as keyof typeof notices]({
      name: user.name,
      email: user.email,
      locale: user.locale ?? "en",
    });
  };
