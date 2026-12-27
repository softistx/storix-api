import { statfs } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { GiB, MIN_FREE_BYTES } from "./constants";

export type FreeBytes = (path: string) => Promise<number>;

// Of the disk `path` is on; of its nearest folder that exists when it does not.
export const freeBytes: FreeBytes = async (path) => {
  try {
    const { bavail, bsize } = await statfs(path);
    return bavail * bsize;
  } catch (error) {
    const parent = dirname(resolve(path));
    if (parent === resolve(path)) throw error;
    return freeBytes(parent);
  }
};

export async function assertFreeSpace(
  paths: readonly string[],
  free: FreeBytes = freeBytes,
) {
  for (const path of paths) {
    const left = await free(path);
    if (left < MIN_FREE_BYTES) {
      throw new Error(
        `not enough free disk space at ${path}: ${(left / GiB).toFixed(1)} GiB left, ${MIN_FREE_BYTES / GiB} GiB needed`,
      );
    }
  }
}
