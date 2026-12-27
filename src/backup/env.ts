import { isAbsolute } from "node:path";
import { defineEnv } from "@softistx/alxia-env";
import { z } from "zod";

// The job's own variables: it never reads src/config/env.ts, so it needs, and
// is given, no other secret of the API. The shared ones have the API's names.

const path = z
  .string()
  .trim()
  .refine(isAbsolute, { message: "must be an absolute path" });
const set = z.string().trim().min(1);
const unsetIfEmpty = z
  .string()
  .transform((value) => value || undefined)
  .optional();
const name = (length: number, fallback: string) =>
  z
    .string()
    .regex(new RegExp(`^[A-Za-z0-9_]{1,${length}}$`), "letters, digits and _")
    .default(fallback);

const shape = {
  BACKUP_PATH: path,
  BACKUP_KEY_FILE: path,
  MONGO_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, "not a MongoDB URI"),
  MONGO_CORE_DATABASE: name(40, "storix_core"),
  MONGO_WORKSPACE_PREFIX: name(30, "storix_ws_"),
  S3_ENDPOINT: z
    .string()
    .transform((value) => value || undefined)
    .pipe(z.url({ protocol: /^https?$/ }).optional())
    .optional(),
  S3_REGION: unsetIfEmpty,
  S3_BUCKET: set,
  S3_ACCESS_KEY: set,
  S3_SECRET_KEY: set,
};

export type Source = Record<string, string | undefined>;

export const readBackupEnv = (source: Source) =>
  defineEnv(shape, { source, secret: ["MONGO_URI", "S3_SECRET_KEY"] });

export type BackupEnv = ReturnType<typeof readBackupEnv>;
