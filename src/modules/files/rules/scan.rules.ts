import type { ScanJob } from "@/queues/scan";
// What the virus scan said of a blob. A blob with no state was never scanned
// (recorded before the scan, or by a server with no scanner).
export const FILE_SCANS = [
  "CLEAN",
  "PENDING",
  "UNSCANNABLE",
  "INFECTED",
] as const;

export type FileScan = (typeof FILE_SCANS)[number];

// The states whose bytes are not for everyone: no listing outside the
// workspace names them, and no job reads them.
export const BLOCKED_SCANS: FileScan[] = ["PENDING", "INFECTED"];

export const isBlockedScan = (scan: FileScan | undefined): boolean =>
  scan !== undefined && BLOCKED_SCANS.includes(scan);

// Who may open the bytes: nobody for `INFECTED`, the account that uploaded them
// while `PENDING` (no link, no public token), anyone who reaches the file
// otherwise.
export function mayOpenScanned(
  blob: { scan?: FileScan | undefined; uploadedBy?: string | undefined },
  accountId: string | null,
): boolean {
  if (blob.scan === "INFECTED") return false;
  if (blob.scan !== "PENDING") return true;
  return accountId !== null && blob.uploadedBy === accountId;
}

// What a `PENDING` blob needs of the queue: the real one, `redis.queues.scans`,
// or a spec's.
export interface ScansQueue {
  add(job: ScanJob, options?: { id?: string }): Promise<unknown>;
}
