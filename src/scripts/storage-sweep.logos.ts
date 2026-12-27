import { isMediaKey } from "@softistx/alxia-media";
import { logoPrefix, type WorkspacesMongo } from "../core/workspaces";
import { ORPHAN_MARGIN_MS, type SweepBucket } from "../modules/files/public";

const PAGE = 100;

export interface LogoSweepReport {
  removed: number;
  // Logos whose removal failed, left for the next run.
  failed: number;
  failedWorkspaces: number;
}

// Removes the logos no workspace shows (uploaded and never set, or a previous
// one whose deletion failed) once 75 minutes old. Like the files' sweep, it
// leaves a suspended or unfinished workspace alone.
export async function sweepLogos(
  core: WorkspacesMongo,
  bucket: SweepBucket,
  now: () => Date,
): Promise<LogoSweepReport> {
  const report = { removed: 0, failed: 0, failedWorkspaces: 0 };
  const workspaces = await core.db.workspaces.findMany({
    filter: { status: "active", suspendedAt: null },
  });
  for (const { id } of workspaces) {
    try {
      const old = await oldLogos(bucket, id, now().getTime());
      if (old.length === 0) continue;
      // Read after the listing: a logo set meanwhile is kept.
      const shown = (await core.db.workspaces.findById(id))?.logoKey;
      for (const key of old) {
        if (key === shown) continue;
        try {
          await bucket.delete({ key: `${logoPrefix(id)}${key}` });
          report.removed += 1;
        } catch (error) {
          report.failed += 1;
          console.error(`logo of workspace ${id} not removed:`, error);
        }
      }
    } catch (error) {
      report.failedWorkspaces += 1;
      console.error(`logos of workspace ${id} not swept:`, error);
    }
  }
  return report;
}

// The keys of the workspace's logos written before the margin.
async function oldLogos(bucket: SweepBucket, id: string, now: number) {
  const prefix = logoPrefix(id);
  const keys: string[] = [];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<SweepBucket["list"]>> = await bucket.list({
      prefix,
      limit: PAGE,
      cursor,
    });
    for (const { key, lastModified } of page.items) {
      const name = key.slice(prefix.length);
      const at = lastModified?.getTime();
      if (!isMediaKey(name) || at === undefined) continue;
      if (at <= now - ORPHAN_MARGIN_MS) keys.push(name);
    }
    cursor = page.nextCursor;
  } while (cursor !== null);
  return keys;
}
