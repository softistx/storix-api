/**
 * The widget's earlier hashed files, kept beside each new build. The build
 * deletes `dist`, while a host page may still hold the loader that names the
 * previous bundle, or an open page may still load one of its chunks later. So a
 * deploy copies `widget.*.js` and `chunk.*.js` aside before the build and puts
 * back, after it, those the new build does not have, for 14 days by their own
 * mtime. The folder they wait in outlives a failed build.
 */

import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";

/** The folder under `deploy/` the files wait in (git-ignored). */
export const KEPT_DIR = ".widget-files";

export const KEPT_DAYS = 14;
const KEPT_MS = KEPT_DAYS * 24 * 60 * 60 * 1000;

const HASHED = /^(?:widget|chunk)\.[^./]+\.js$/;

/**
 * What to do with the files set aside: `restore` into `dist` those young enough
 * that the new build lacks (its own files always win), `drop` the older ones.
 */
export function keptPlan(input: {
  saved: { name: string; mtimeMs: number }[];
  /** The names in `dist` after the build. */
  built: string[];
  now: number;
}): { restore: string[]; drop: string[] } {
  const built = new Set(input.built);
  const restore: string[] = [];
  const drop: string[] = [];
  for (const { name, mtimeMs } of input.saved) {
    if (!HASHED.test(name)) continue;
    if (input.now - mtimeMs > KEPT_MS) drop.push(name);
    else if (!built.has(name)) restore.push(name);
  }
  return { restore, drop };
}

/** Copies one file with its mtime, which is what its age is counted from. */
async function copyDated(from: string, to: string) {
  const { atime, mtime } = await stat(from);
  await copyFile(from, to);
  await utimes(to, atime, mtime);
}

const hashedIn = async (dir: string) =>
  existsSync(dir) ? (await readdir(dir)).filter((n) => HASHED.test(n)) : [];

/** Before the build: copies the hashed files of `dist` into `kept`. */
export async function saveWidgetFiles(dist: string, kept: string) {
  await mkdir(kept, { recursive: true });
  const names = await hashedIn(dist);
  for (const name of names) await copyDated(join(dist, name), join(kept, name));
}

/** After the build: applies {@link keptPlan} and says how many came back. */
export async function restoreWidgetFiles(
  dist: string,
  kept: string,
  now = Date.now(),
) {
  const saved = await Promise.all(
    (await hashedIn(kept)).map(async (name) => ({
      name,
      mtimeMs: (await stat(join(kept, name))).mtimeMs,
    })),
  );
  const { restore, drop } = keptPlan({
    saved,
    built: await readdir(dist),
    now,
  });
  for (const name of restore)
    await copyDated(join(kept, name), join(dist, name));
  for (const name of drop) await rm(join(kept, name));
  return { restored: restore.length, dropped: drop.length };
}
