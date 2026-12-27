import { mkdir, readdir, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { BackupEnv } from "./env";

export function within(folder: string, path: string) {
  const from = relative(folder, path);
  return from !== ".." && !from.startsWith(`..${sep}`) && !isAbsolute(from);
}

// A folder to restore files into: empty, and never among the backups.
export async function prepareDestination(destination: string, backups: string) {
  const path = resolve(destination);
  const refuse = () => {
    throw new Error(`the destination cannot be inside ${backups}`);
  };
  if (within(resolve(backups), path)) refuse();
  await mkdir(path, { recursive: true, mode: 0o700 });
  // A symbolic link could point back among the backups.
  if (within(await realpath(backups), await realpath(path))) refuse();
  if ((await readdir(path)).length > 0) {
    throw new Error(`the destination ${path} is not empty`);
  }
  return path;
}

// A database to restore into: a name no live database has or could get.
export function assertRestoreDatabase(
  into: string,
  existing: readonly string[],
  env: Pick<BackupEnv, "MONGO_CORE_DATABASE" | "MONGO_WORKSPACE_PREFIX">,
) {
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(into)) {
    throw new Error(`"${into}" is not a database name`);
  }
  const lower = into.toLowerCase();
  const prefix = env.MONGO_WORKSPACE_PREFIX.toLowerCase();
  if (
    lower === env.MONGO_CORE_DATABASE.toLowerCase() ||
    lower.startsWith(prefix) ||
    ["admin", "local", "config"].includes(lower)
  ) {
    throw new Error(
      `${into} is a name the application uses: restore into another one`,
    );
  }
  if (existing.some((name) => name.toLowerCase() === lower)) {
    throw new Error(`the database ${into} already exists`);
  }
}
