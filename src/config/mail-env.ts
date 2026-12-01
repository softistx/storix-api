import { z } from "zod";

// The mail settings of the env schema (src/config/env.ts spreads them in).
// An empty value is unset.
const smtpUrl = z
  .string()
  .regex(/^smtps?:\/\/[^/]/, "not an smtp:// or smtps:// URL");

// `bumail` is the deprecated alias of `api` (the first spelling of the setting).
const mailTransport = z
  .enum(["api", "bumail", "smtp"])
  .transform((value) => (value === "bumail" ? "api" : value));

const unsetIfEmpty = z
  .string()
  .transform((value) => value || undefined)
  .optional();

export const mailEnv = (production: boolean) => ({
  // MAIL_TRANSPORT: how mail leaves, `api` (bumail's Mail API) or `smtp`
  // (bumail's SMTP submission, through MAIL_URL); `bumail` is a deprecated
  // alias of `api`. Unset in production: `smtp`, so a deploy does not change
  // until the key exists. Unset elsewhere: SMTP when MAIL_URL is set, else
  // the console.
  MAIL_TRANSPORT: production
    ? mailTransport.default("smtp")
    : z
        .string()
        .transform((value) => value || undefined)
        .pipe(mailTransport.optional())
        .optional(),
  // MAIL_URL: the SMTP server of the `smtp` transport (required with it,
  // src/config/mailer.ts). An empty value is unset.
  MAIL_URL: z
    .string()
    .transform((value) => value || undefined)
    .pipe(smtpUrl.optional())
    .optional(),
  // BUMAIL_URL: bumail's GraphQL endpoint, reached on the private network
  // `bumail-internal` only.
  BUMAIL_URL: z
    .string()
    .transform((value) => value || "http://bumail-app:8090/graphql")
    .pipe(z.url({ protocol: /^https?$/ }))
    .default("http://bumail-app:8090/graphql"),
  // BUMAIL_API_KEY_FILE: the file holding the app's `bumail_...` service key
  // (a mounted secret, mode 0600). Required with the `api` transport in
  // production; the key itself is never an environment variable.
  BUMAIL_API_KEY_FILE: unsetIfEmpty,
});
