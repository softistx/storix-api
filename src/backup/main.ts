import { stat } from "node:fs/promises";
import { readKeyFile } from "@softistx/mongo-backup";
import { MongoClient } from "mongodb";
import { BackupUsageError, type Command, parseCommand } from "./command";
import { CORE_PART, FILES_PART, WORKSPACE_PART } from "./constants";
import { databaseNames, workspaceIdsIn } from "./databases";
import type { FreeBytes } from "./disk";
import { readBackupEnv, type Source } from "./env";
import { safeError } from "./errors";
import { type Context, runPart } from "./parts";
import { type Print, reportPart } from "./report";

export interface Io {
  print?: Print;
  complain?: Print;
  free?: FreeBytes;
}

async function contextOf(source: Source, free?: FreeBytes): Promise<Context> {
  const env = readBackupEnv(source);
  const folder = await stat(env.BACKUP_PATH).catch(() => undefined);
  if (!folder?.isDirectory()) {
    throw new Error(`BACKUP_PATH is not a folder: ${env.BACKUP_PATH}`);
  }
  const keys = await readKeyFile(env.BACKUP_KEY_FILE);
  const client = new MongoClient(env.MONGO_URI, {
    serverSelectionTimeoutMS: 10_000,
  });
  return { env, keys, client, free };
}

// The core database, each workspace's found on the server, then the files.
// A listing that fails is its own failed line: the other parts still run.
async function run(context: Context, command: Command, print: Print) {
  const one = (part: string) =>
    reportPart(print, command.name, part, () =>
      runPart(context, command, part),
    );
  if (command.name === "restore") return one(command.part);
  const results = [await one(CORE_PART)];
  let ids: string[] = [];
  try {
    ids = workspaceIdsIn(
      await databaseNames(context.client),
      context.env.MONGO_WORKSPACE_PREFIX,
    );
  } catch (error) {
    results.push(
      await reportPart(print, command.name, "workspaces", () =>
        Promise.reject(error),
      ),
    );
  }
  for (const id of ids) results.push(await one(`${WORKSPACE_PART}${id}`));
  results.push(await one(FILES_PART));
  return results.every(Boolean);
}

// Runs one command; the exit code. One JSON line per part on `print`.
export async function main(
  args: readonly string[],
  source: Source,
  { print = console.log, complain = console.error, free }: Io = {},
) {
  let command: Command;
  try {
    command = parseCommand(args);
  } catch (error) {
    if (!(error instanceof BackupUsageError)) throw error;
    complain(error.message);
    return 2;
  }
  let context: Context;
  try {
    context = await contextOf(source, free);
  } catch (error) {
    print(
      JSON.stringify({
        command: command.name,
        ok: false,
        error: safeError(error),
      }),
    );
    return 1;
  }
  try {
    return (await run(context, command, print)) ? 0 : 1;
  } finally {
    await context.client.close();
  }
}
