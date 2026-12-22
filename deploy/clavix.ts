/**
 * The identity provider settings and secret files, checked by deploy.ts before
 * anything is built. Pure: the caller hands what it found on disk. Only file
 * metadata is looked at, never a content.
 */

import { resolve } from "node:path";

/**
 * The provider's names of the env file: all set or all absent. With none set
 * the stack runs without the provider.
 */
export const CLAVIX_SETTINGS = [
  "CLAVIX_ISSUER",
  "CLAVIX_AUDIENCE",
  "CLAVIX_SCOPE",
  "CLAVIX_CLIENT_ID",
  "CLAVIX_MACHINE_CLIENT_ID",
  "CLAVIX_SECRETS_DIR",
] as const;

/**
 * The secret files of CLAVIX_SECRETS_DIR and the bytes each needs at least:
 * the UI takes the first two (it refuses a session secret under 32
 * characters), the API the last two.
 */
export const CLAVIX_SECRET_FILES = {
  "storix-client-secret": 1,
  "storix-session-secret": 32,
  "storix-webhook-secret": 1,
  "storix-machine-client-secret": 1,
} as const;

/** The uid of both images' `bun` user. */
export const CLAVIX_SECRET_UID = 1000;

export type SecretStat = {
  isFile: boolean;
  mode: number;
  uid: number;
  size: number;
};

function fileProblem(
  path: string,
  found: SecretStat | undefined,
  minBytes: number,
): string | undefined {
  if (!found) return `${path} is missing`;
  if (!found.isFile) return `${path} is not a regular file`;
  if (found.size === 0) return `${path} is empty`;
  if (found.size < minBytes)
    return `${path} is shorter than ${minBytes} characters`;
  if (found.uid !== CLAVIX_SECRET_UID)
    return `${path} is owned by uid ${found.uid}, not ${CLAVIX_SECRET_UID} (the images' bun user)`;
  // The apps refuse a secret file that group or others can read.
  if ((found.mode & 0o077) !== 0 || (found.mode & 0o400) === 0)
    return `${path} has mode ${(found.mode & 0o777).toString(8)}: chmod 400`;
  return undefined;
}

/**
 * What is wrong with the provider settings and secret files, one message each,
 * naming settings and files only. `stat` is undefined for an absent file. A
 * relative CLAVIX_SECRETS_DIR is read from deploy/, as compose does. Nothing
 * set is no problem; a partial set names what is missing.
 */
export function clavixProblems(
  values: Record<string, string>,
  deployDir: string,
  stat: (path: string) => SecretStat | undefined,
): string[] {
  const unset = (name: string) =>
    !values[name]?.trim() || values[name] === "CHANGE_ME";
  if (CLAVIX_SETTINGS.every((name) => !values[name]?.trim())) return [];
  const problems = CLAVIX_SETTINGS.filter(unset).map(
    (name) => `${name} is required: the identity settings go together`,
  );
  if (unset("CLAVIX_SECRETS_DIR")) return problems;
  const dir = resolve(deployDir, values["CLAVIX_SECRETS_DIR"] ?? "");
  for (const [name, minBytes] of Object.entries(CLAVIX_SECRET_FILES)) {
    const path = resolve(dir, name);
    const problem = fileProblem(path, stat(path), minBytes);
    if (problem) problems.push(problem);
  }
  return problems;
}
