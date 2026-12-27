import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { BackupKeys } from "@softistx/mongo-backup";
import type { MongoClient } from "mongodb";
import { openBucket } from "../core/storage/storage.bucket";
import type { Command } from "./command";
import { FILES_PART } from "./constants";
import { mongoPartOf } from "./databases";
import { prepareDestination } from "./destination";
import { assertFreeSpace, type FreeBytes } from "./disk";
import type { BackupEnv } from "./env";
import { backupFiles, bindFiles, drillFiles, restoreFiles } from "./files-part";
import { filesSource } from "./files-source";
import { backupMongo, drillMongo, restoreMongo } from "./mongo-part";
import { withTempDir } from "./temp";

export interface Context {
  readonly env: BackupEnv;
  readonly keys: BackupKeys;
  readonly client: MongoClient;
  readonly free?: FreeBytes | undefined;
}

const bucketOf = (env: BackupEnv) =>
  openBucket({
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
  });

async function runFiles(context: Context, command: Command, tmp: string) {
  const { env, keys, free } = context;
  const files = bindFiles(env.BACKUP_PATH, keys, tmp);
  if (command.name === "backup") {
    return backupFiles(files, filesSource(bucketOf(env)));
  }
  if (command.name === "drill") {
    const scratch = join(tmp, "restored");
    await mkdir(scratch);
    return drillFiles(files, scratch);
  }
  const { destination, id } = command;
  await assertFreeSpace([dirname(resolve(destination))], free);
  const directory = await prepareDestination(destination, env.BACKUP_PATH);
  return { ...(await restoreFiles(files, directory, id)), directory };
}

// One part of one command, staging in a folder of its own.
export async function runPart(
  context: Context,
  command: Command,
  part: string,
) {
  const { env, client, free } = context;
  if (command.name === "backup") {
    await assertFreeSpace([env.BACKUP_PATH, tmpdir()], free);
  }
  if (command.name === "drill") await assertFreeSpace([tmpdir()], free);
  return withTempDir(async (tmpDir) => {
    if (part === FILES_PART) return runFiles(context, command, tmpDir);
    const options = { client, env, tmpDir, ...mongoPartOf(part, env) };
    if (command.name === "backup") return backupMongo(options);
    if (command.name === "drill") return drillMongo(options);
    return restoreMongo(options, command.destination, command.id);
  });
}
