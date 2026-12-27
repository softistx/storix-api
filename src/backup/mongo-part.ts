import { DEFAULT_FULL_EVERY, mongoBackups } from "@softistx/mongo-backup";
import type { MongoClient } from "mongodb";
import { keepWithin, MONGO_MAX_TOTAL_SIZE } from "./constants";
import { databaseNames } from "./databases";
import { assertRestoreDatabase } from "./destination";
import type { BackupEnv } from "./env";

export interface MongoPartOptions {
  readonly client: MongoClient;
  // The backup's name and folder.
  readonly name: string;
  readonly database: string;
  readonly env: BackupEnv;
  readonly tmpDir: string;
}

const backupsOf = ({ client, name, database, env, tmpDir }: MongoPartOptions) =>
  mongoBackups({
    db: client.db(database),
    name,
    repository: env.BACKUP_PATH,
    keyFile: env.BACKUP_KEY_FILE,
    tmpDir,
    fullEvery: DEFAULT_FULL_EVERY,
    // Rotated below: `run` does not say when the size is still over.
    keep: false,
  });

export async function backupMongo(options: MongoPartOptions) {
  const { client, database } = options;
  // A database that does not exist would back up as an empty one.
  const collections = await client.db(database).listCollections().toArray();
  if (collections.length === 0) {
    throw new Error(`the database ${database} holds no collection`);
  }
  const backups = backupsOf(options);
  const run = await backups.run();
  const { backups: bound } = await backups.binding();
  const pruned = await bound.prune({ keep: keepWithin(MONGO_MAX_TOTAL_SIZE) });
  return {
    id: run.id,
    kind: run.kind,
    removed: pruned.removed.length,
    overSize: pruned.overSize,
  };
}

// The newest backup into a database of its own, counted, then dropped.
export async function drillMongo(options: MongoPartOptions) {
  const { id, collections } = await backupsOf(options).drill();
  return {
    id,
    collections: collections.length,
    documents: collections.reduce((sum, one) => sum + one.documents, 0),
  };
}

// A backup into a database that does not exist yet, never over data.
export async function restoreMongo(
  options: MongoPartOptions,
  into: string,
  at?: string,
) {
  assertRestoreDatabase(into, await databaseNames(options.client), options.env);
  const restored = await backupsOf(options).restore({
    into: options.client.db(into),
    ...(at && { at }),
  });
  return { id: restored.id, database: into };
}
