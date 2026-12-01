/**
 * The mail settings of the env file and the bumail service key file, checked by
 * deploy.ts before anything is built. Kept apart from plan.ts (the steps) like
 * backup.ts. Nothing here reads the key: only whether the file is there.
 */

import { resolve } from "node:path";

/** The key file's default place, relative to deploy/ (`MAIL_API_KEY_FILE` moves it). */
export const MAIL_KEY_FILE = "secrets/mail_api_key";

/** The mail transport the env file selects: bumail unless it says smtp. */
export const mailTransportOf = (values: Record<string, string>) =>
  values["MAIL_TRANSPORT"] === "smtp" ? "smtp" : "bumail";

/** The key file's absolute path: `MAIL_API_KEY_FILE` (relative to deploy/), else the default. */
export function mailKeyPath(
  values: Record<string, string>,
  deployDir: string,
): string {
  return resolve(deployDir, values["MAIL_API_KEY_FILE"] || MAIL_KEY_FILE);
}

/**
 * What is wrong with the mail settings and the key file. `key` is what the
 * caller found at `mailKeyPath` (nothing is read here, and never its content):
 * with the bumail transport it must exist with mode 600 or 400; with smtp,
 * MAIL_URL is required instead.
 */
export function mailProblems(
  values: Record<string, string>,
  key: { exists: boolean; mode: number },
): string[] {
  if (mailTransportOf(values) === "smtp") {
    const url = values["MAIL_URL"];
    return url === undefined || url === "" || url === "CHANGE_ME"
      ? ["MAIL_URL is required with MAIL_TRANSPORT=smtp"]
      : [];
  }
  const where = values["MAIL_API_KEY_FILE"] || `deploy/${MAIL_KEY_FILE}`;
  if (!key.exists)
    return [
      `${where} is missing: the bumail service key, mode 600 (docs/deployment.md, "Mail")`,
    ];
  return key.mode === 0o600 || key.mode === 0o400
    ? []
    : [`${where} has mode ${key.mode.toString(8)}: chmod 600`];
}
