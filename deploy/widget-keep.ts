/**
 * The widget's earlier hashed files, kept beside each new build. The build
 * deletes `dist`, while a host page may still hold the loader that names the
 * previous bundle, or an open page may still load one of its chunks later. So a
 * deploy copies `widget.*.js` and `chunk.*.js` aside before the build and puts
 * back, after it, those the new build does not have, for 14 days from the deploy
 * that replaced them. The folder they wait in outlives a failed build.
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
 * that the new build lacks, `drop` the older ones and those the new build has
 * (its own files always win, and count again from the deploy that replaces them).
 */
export function keptPlan(input: {
  /** `mtimeMs`: when the file was set aside, not when it was built. */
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
    if (built.has(name) || input.now - mtimeMs > KEPT_MS) drop.push(name);
    else restore.push(name);
  }
  return { restore, drop };
}

const hashedIn = async (dir: string) =>
  existsSync(dir) ? (await readdir(dir)).filter((n) => HASHED.test(n)) : [];

/**
 * Before the build: copies the hashed files of `dist` into `kept`, dated now. One
 * already there was replaced by an earlier deploy: it keeps that date.
 */
export async function saveWidgetFiles(
  dist: string,
  kept: string,
  now = Date.now(),
) {
  await mkdir(kept, { recursive: true });
  const known = new Set(await hashedIn(kept));
  for (const name of await hashedIn(dist)) {
    if (known.has(name)) continue;
    await copyFile(join(dist, name), join(kept, name));
    await utimes(join(kept, name), new Date(now), new Date(now));
  }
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
    await copyFile(join(kept, name), join(dist, name));
  for (const name of drop) await rm(join(kept, name));
  return { restored: restore.length, dropped: drop.length };
}
