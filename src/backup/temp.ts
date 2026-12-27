import { rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const live = new Set<string>();

export async function withTempDir<T>(use: (dir: string) => Promise<T>) {
  const dir = await mkdtemp(join(tmpdir(), "storix-backup-"));
  live.add(dir);
  try {
    return await use(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
    live.delete(dir);
  }
}

// For a signal: nothing awaits after it.
export function removeTempDirs() {
  for (const dir of live) rmSync(dir, { recursive: true, force: true });
  live.clear();
}
