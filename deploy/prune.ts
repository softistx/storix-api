/** Frees the disk once the new containers are healthy. */

import { $ } from "bun";
import { staleImages } from "./plan";

// Only this app's images; never `system prune -a` nor `--volumes`. Returns how
// many old image tags went.
export async function pruneImages(input: {
  keepTag: string;
  namePrefix: string;
}): Promise<number> {
  const lines = async (cmd: Promise<{ stdout: Buffer }>) =>
    (await cmd).stdout
      .toString()
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l !== "");
  await $`docker image prune -f`.quiet().nothrow();
  const stale = staleImages({
    images: await lines(
      $`docker image ls --format ${"{{.Repository}}:{{.Tag}}"}`
        .quiet()
        .nothrow(),
    ),
    inUse: await lines(
      $`docker ps -a --format ${"{{.Image}}"}`.quiet().nothrow(),
    ),
    ...input,
  });
  for (const ref of stale) await $`docker rmi ${ref}`.quiet().nothrow();
  await $`docker builder prune -f --filter until=24h`.quiet().nothrow();
  return stale.length;
}
