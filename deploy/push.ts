/**
 * The Web Push key file of the env file (`VAPID_KEYS_FILE`), optional: without
 * it, or while the file is not on the host yet, the stack deploys with push off
 * and compose mounts `/dev/null` in its place. Nothing here reads the file.
 */

import { resolve } from "node:path";
import type { SecretStat } from "./clavix";

/** The uid of the image's `bun` user: the key file must belong to it to be readable in the container. */
export const VAPID_KEYS_UID = 1000;

type Stat = (path: string) => SecretStat | undefined;

/**
 * What compose's own environment has to override: a file named but not on the
 * host is replaced by `/dev/null`, so compose still mounts something.
 */
export function pushEnv(
  values: Record<string, string>,
  deployDir: string,
  stat: Stat,
): Record<string, string> {
  const file = values["VAPID_KEYS_FILE"];
  if (!file || stat(resolve(deployDir, file))) return {};
  return { VAPID_KEYS_FILE: "/dev/null" };
}

/** What is wrong with the key file. An absent one is not a problem: push is off. */
export function pushProblems(
  values: Record<string, string>,
  deployDir: string,
  stat: Stat,
): string[] {
  const file = values["VAPID_KEYS_FILE"];
  if (!file) return [];
  const found = stat(resolve(deployDir, file));
  if (!found) return [];
  if (!found.isFile) return [`${file} is not a regular file`];
  const problems: string[] = [];
  const mode = found.mode & 0o777;
  if (mode !== 0o600 && mode !== 0o400)
    problems.push(`${file} has mode ${mode.toString(8)}: chmod 600`);
  if (found.uid !== VAPID_KEYS_UID)
    problems.push(
      `${file} is owned by uid ${found.uid}, not ${VAPID_KEYS_UID} (the image's bun user): chown ${VAPID_KEYS_UID}:${VAPID_KEYS_UID} (docs/deployment.md, "Web Push")`,
    );
  return problems;
}
