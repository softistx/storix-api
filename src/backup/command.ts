import {
  CORE_PART,
  FILES_PART,
  WORKSPACE_ID,
  WORKSPACE_PART,
} from "./constants";

export const USAGE = `usage: local-backup backup
       local-backup drill
       local-backup restore <core|files|workspace:<id>> <destination> [backup-id]`;

export class BackupUsageError extends Error {}

export type Command =
  | { name: "backup" }
  | { name: "drill" }
  | {
      name: "restore";
      part: string;
      // A database name for core and a workspace, a folder for the files.
      destination: string;
      id?: string | undefined;
    };

export const isPart = (part: string) =>
  part === CORE_PART ||
  part === FILES_PART ||
  (part.startsWith(WORKSPACE_PART) &&
    WORKSPACE_ID.test(part.slice(WORKSPACE_PART.length)));

export function parseCommand(args: readonly string[]): Command {
  const [name, part, destination, id, ...extra] = args;
  if ((name === "backup" || name === "drill") && part === undefined) {
    return { name };
  }
  if (
    name === "restore" &&
    part !== undefined &&
    isPart(part) &&
    destination &&
    extra.length === 0
  ) {
    return { name, part, destination, id };
  }
  throw new BackupUsageError(USAGE);
}
