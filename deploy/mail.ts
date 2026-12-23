/**
 * The mail settings of the env file and the bumail service key file, checked by
 * deploy.ts before anything is built. Kept apart from plan.ts (the steps) like
 * backup.ts. Nothing here reads the key: only whether the file is there.
 */

import { resolve } from "node:path";

/** The mail transport the env file selects: smtp unless it says api (`bumail`, the deprecated alias of api, too). */
export const mailTransportOf = (values: Record<string, string>) => {
  const transport = values["MAIL_TRANSPORT"];
  return transport === "api" || transport === "bumail" ? "api" : "smtp";
};

/**
 * The key file's absolute path (`MAIL_API_KEY_FILE`, relative to deploy/), or
 * undefined when it is not set. Compose mounts `/dev/null` in its place with
 * the smtp transport, so a host without the key still deploys.
 */
export function mailKeyPath(
  values: Record<string, string>,
  deployDir: string,
): string | undefined {
  const file = values["MAIL_API_KEY_FILE"];
  return file ? resolve(deployDir, file) : undefined;
}

/** The uid of the image's `bun` user: the key file must belong to it to be readable in the container. */
export const MAIL_KEY_UID = 1000;

/** The backup alert is on: the `backup` service runs (`--backup`) and has a recipient. */
export const alertsOf = (values: Record<string, string>, backup: boolean) =>
  backup && Boolean(values["BACKUP_ALERT_TO"]);

/** The bumail key file is read: by the api transport, and by the backup alert whatever the transport. */
export const needsMailKey = (values: Record<string, string>, backup: boolean) =>
  mailTransportOf(values) === "api" || alertsOf(values, backup);

/**
 * What is wrong with the mail settings and the key file. `key` is what the
 * caller found at `mailKeyPath` (nothing is read here, and never its content):
 * smtp (the default) requires MAIL_URL. The key file matters with the api
 * transport and with the backup alert (`backup` and BACKUP_ALERT_TO): it must
 * then be named by MAIL_API_KEY_FILE and exist with mode 600 or 400, owned by
 * uid 1000. Otherwise it is not looked at.
 */
export function mailProblems(
  values: Record<string, string>,
  key: { exists: boolean; mode: number; uid?: number },
  backup = false,
): string[] {
  const url = values["MAIL_URL"];
  const problems: string[] =
    mailTransportOf(values) === "smtp" &&
    (url === undefined || url === "" || url === "CHANGE_ME")
      ? ["MAIL_URL is required with MAIL_TRANSPORT=smtp (the default)"]
      : [];
  if (!needsMailKey(values, backup)) return problems;
  const why =
    mailTransportOf(values) === "api"
      ? "with MAIL_TRANSPORT=api"
      : "for the backup alert (BACKUP_ALERT_TO)";
  const where = values["MAIL_API_KEY_FILE"];
  if (!where)
    return [
      ...problems,
      `MAIL_API_KEY_FILE is required ${why} (e.g. ./secrets/mail_api_key)`,
    ];
  if (!key.exists)
    return [
      ...problems,
      `${where} is missing: the bumail service key, mode 600 (docs/deployment.md, "Mail")`,
    ];
  if (key.mode !== 0o600 && key.mode !== 0o400)
    problems.push(`${where} has mode ${key.mode.toString(8)}: chmod 600`);
  if (key.uid !== undefined && key.uid !== MAIL_KEY_UID)
    problems.push(
      `${where} is owned by uid ${key.uid}, not ${MAIL_KEY_UID} (the image's bun user): chown ${MAIL_KEY_UID}:${MAIL_KEY_UID} (docs/deployment.md, "Mail")`,
    );
  return problems;
}
