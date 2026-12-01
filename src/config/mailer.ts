import { readFileSync } from "node:fs";
import {
  createConsoleMailer,
  type Mailer,
  MailFailure,
  MailRefused,
} from "@softistx/mail";
import { createBumailMailer } from "@softistx/mail-bumail";
import { createSmtpMailer } from "@softistx/mail-smtp";
import nodemailer from "nodemailer";
import { env, production } from "./env";

export type MailSettings = {
  transport: "api" | "smtp" | undefined;
  smtpUrl: string | undefined;
  bumailUrl: string;
  keyFile: string | undefined;
  from: string;
  production: boolean;
};

// The key's shape only (bumail's isServiceKey): whether it stands is
// `sendEmail`'s to say. Quotes no value.
export function bumailKeyOf(
  file: string,
  read: (file: string) => string = (path) => readFileSync(path, "utf8"),
): string {
  let key: string;
  try {
    key = read(file).trim();
  } catch {
    throw new Error(`BUMAIL_API_KEY_FILE ${file} cannot be read`);
  }
  if (!/^bumail_\S+$/.test(key))
    throw new Error(`BUMAIL_API_KEY_FILE ${file} does not hold a bumail_ key`);
  return key;
}

// The mailer for one set of settings: bumail's Mail API, SMTP through
// MAIL_URL, or, with neither outside production, the console mailer that
// prints each mail. A missing piece stops the start-up.
export function buildMailer(
  settings: MailSettings,
  read?: (file: string) => string,
): Mailer {
  const transport = transportOf(settings);
  if (transport === "smtp") {
    if (!settings.smtpUrl)
      throw new Error("MAIL_URL is required with MAIL_TRANSPORT=smtp");
    return createSmtpMailer({
      transporter: nodemailer.createTransport(settings.smtpUrl),
    });
  }
  if (transport === "api") {
    if (!settings.keyFile) {
      if (settings.production)
        throw new Error(
          "BUMAIL_API_KEY_FILE is required with MAIL_TRANSPORT=api",
        );
      return createConsoleMailer();
    }
    return createBumailMailer({
      url: settings.bumailUrl,
      key: bumailKeyOf(settings.keyFile, read),
      from: { name: "storix", address: settings.from },
    });
  }
  return createConsoleMailer();
}

let shared: Mailer | undefined;

// The mailer the server and the worker send with, built once from the env.
export function serverMailer(): Mailer {
  shared ??= buildMailer({
    transport: env.MAIL_TRANSPORT,
    smtpUrl: env.MAIL_URL,
    bumailUrl: env.BUMAIL_URL,
    keyFile: env.BUMAIL_API_KEY_FILE,
    from: env.MAIL_FROM,
    production,
  });
  return shared;
}

// A thin Mailer that builds the server's one on its first send, so a process
// that never sends (db:sync, db:migrate, the jobs) needs no key.
export function lazyMailer(): Mailer {
  return { send: (message) => serverMailer().send(message) };
}

// The transport the settings select, as buildMailer reads them.
export function transportOf(
  settings: Pick<MailSettings, "transport" | "smtpUrl" | "production">,
): "api" | "smtp" | undefined {
  // Unset: smtp in production (a deploy changes nothing until the key exists)
  // and wherever MAIL_URL is set, else the console.
  return (
    settings.transport ??
    (settings.production || settings.smtpUrl ? "smtp" : undefined)
  );
}

// Boot check of the bumail key, with a send that sends nothing: from a domain
// no key may send from. A valid key answers SEND_DOMAIN_FORBIDDEN; a revoked
// or wrong one answers UNAUTHENTICATED, a configuration error that must stop
// the boot rather than be retried for ever. Any other answer (an outage, a
// refusal) only warns: whether bumail is up is not the boot's to decide.
export async function probeMailer(
  mailer: Mailer,
  warn: (message: string) => void = (message) => console.warn(message),
): Promise<void> {
  try {
    await mailer.send({
      from: { name: "probe", address: "probe@invalid.example" },
      to: "probe@invalid.example",
      subject: "probe",
      text: "probe",
      html: "<p>probe</p>",
    });
  } catch (error) {
    const code = (error as { cause?: { code?: string | null } }).cause?.code;
    if (
      code === "UNAUTHENTICATED" ||
      code === "FORBIDDEN" ||
      code === "SEND_SCOPE_REQUIRED"
    )
      throw new Error(
        `bumail refused the service key (${code}): revoked, wrong or without the mail:send scope, rotate it (docs/deployment.md, Mail)`,
      );
    if (error instanceof MailRefused || error instanceof MailFailure)
      warn(`bumail key probe: ${code ?? "no code"}`);
    else throw error;
  }
}

// Start-up of the server and the worker: builds the mailer (the key's shape
// is checked there) and, with the api transport, probes the key.
export async function startMailer(): Promise<void> {
  const mailer = serverMailer();
  const transport = transportOf({
    transport: env.MAIL_TRANSPORT,
    smtpUrl: env.MAIL_URL,
    production,
  });
  if (transport === "api" && env.BUMAIL_API_KEY_FILE) await probeMailer(mailer);
}
