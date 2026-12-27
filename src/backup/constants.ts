import { DEFAULT_KEEP } from "@softistx/mongo-backup";

export const GiB = 1024 ** 3;

// The most one backup may weigh on disk: each database, then the files.
export const MONGO_MAX_TOTAL_SIZE = GiB;
export const FILES_MAX_TOTAL_SIZE = 10 * GiB;
// No part starts with less than this free.
export const MIN_FREE_BYTES = 5 * GiB;

export const keepWithin = (maxTotalSize: number) => ({
  ...DEFAULT_KEEP,
  maxTotalSize,
});

// Also the backup's name and its folder under BACKUP_PATH.
export const CORE_PART = "core";
export const FILES_PART = "files";
export const WORKSPACE_PART = "workspace:";

// A workspace's id: a MongoDB ObjectId in hexadecimal.
export const WORKSPACE_ID = /^[0-9a-f]{24}$/;
