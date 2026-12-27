import { readdir } from "node:fs/promises";
import {
  type BackupInfo,
  type BackupSource,
  type BoundBackup,
  bindBackup,
  defineBackup,
  directoryTarget,
  localRepository,
} from "@softistx/backup";
import { type BackupKeys, DEFAULT_FULL_EVERY } from "@softistx/mongo-backup";
import { FILES_MAX_TOTAL_SIZE, FILES_PART, keepWithin } from "./constants";

export interface FilesBackups {
  readonly backups: BoundBackup;
  readonly keys: BackupKeys;
}

export const bindFiles = (
  path: string,
  keys: BackupKeys,
  tmpDir: string,
): FilesBackups => ({
  keys,
  backups: bindBackup(defineBackup({ name: FILES_PART }), {
    repositories: [localRepository({ path })],
    recipients: [keys.recipient],
    signing: { key: keys.signingKey },
    tmpDir,
  }),
});

// A full backup when none is younger than a week, else an incremental.
export const kindFor = (
  backups: readonly Pick<BackupInfo, "kind" | "createdAt">[],
  now: Date,
) =>
  backups.some(
    (backup) =>
      backup.kind === "full" &&
      now.getTime() - backup.createdAt.getTime() < DEFAULT_FULL_EVERY,
  )
    ? "incremental"
    : "full";

// One backup, read back with the key, then the rotation.
export async function backupFiles(
  { backups, keys }: FilesBackups,
  source: BackupSource,
) {
  const identities = [keys.identity];
  const kind = kindFor((await backups.list()).backups, new Date());
  const created = await backups.create(
    source,
    kind === "full" ? { kind } : { kind, identities },
  );
  await backups.verify(created.id, { identities });
  const pruned = await backups.prune({
    keep: keepWithin(FILES_MAX_TOTAL_SIZE),
  });
  return {
    id: created.id,
    kind: created.kind,
    entries: created.entries,
    removed: pruned.removed.length,
    overSize: pruned.overSize,
  };
}

// The backup named, or the newest; none is a failure, and so is a manifest
// that does not read: it may be the newest.
async function chosen({ backups }: FilesBackups, id?: string) {
  if (id) return id;
  const listing = await backups.list();
  if (listing.unreadable.length > 0) {
    throw new Error(`unreadable backups: ${listing.unreadable.join(", ")}`);
  }
  const newest = listing.backups.at(-1);
  if (!newest) throw new Error(`there is no backup of ${FILES_PART} yet`);
  return newest.id;
}

// A backup, verified, then written into the empty `directory`.
export async function restoreFiles(
  files: FilesBackups,
  directory: string,
  id?: string,
) {
  const identities = [files.keys.identity];
  const backup = await chosen(files, id);
  await files.backups.verify(backup, { identities });
  const restored = await files.backups.restore(
    backup,
    directoryTarget({ path: directory }),
    { identities },
  );
  return { id: restored.id, entries: restored.entries.length };
}

// The newest backup, verified and really restored into `directory`, a scratch
// folder: every entry must be a file there.
export async function drillFiles(files: FilesBackups, directory: string) {
  const restored = await restoreFiles(files, directory);
  const written = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  });
  const found = written.filter((entry) => entry.isFile()).length;
  if (found !== restored.entries) {
    throw new Error(
      `the restore wrote ${found} files of ${restored.entries} entries`,
    );
  }
  return restored;
}
