import type { MediaScan, MediaScanner } from "@softistx/alxia-media";
import type { AuditActor, AuditEventInput, Auditor } from "@/core/audit";

// What a stored upload is remembered as, until the file is recorded.
export type StoredVerdict = "CLEAN" | "PENDING" | "UNSCANNABLE";

// What the app hands the media mounts when a scanner is configured
// (src/app.ts). `remember` writes in the workspace's database and throws when
// it cannot: the upload then fails.
export interface Scanning {
  scanner: MediaScanner;
  remember(
    database: unknown,
    key: string,
    verdict: StoredVerdict,
  ): Promise<void>;
  auditor: Auditor;
}

// Whose upload it is, for the verdict and for the audit log.
export interface ScannedUpload {
  workspaceId: string;
  database: unknown;
  actor: AuditActor;
  target: AuditEventInput["target"];
}

export const SCAN_TIMEOUT_MS = 120_000;

const verdicts = {
  clean: "CLEAN",
  pending: "PENDING",
  unscannable: "UNSCANNABLE",
} as const;

// The `scan` option of a media kind, to spread in it: nothing without a
// scanner. A file nobody can look through (encrypted, over the scanner's
// limits) is accepted, and marked.
export function scanOption<Ctx extends { ip?: string | null | undefined }>(
  scanning: Scanning | undefined,
  kind: {
    onUnavailable: NonNullable<MediaScan<Ctx>["onUnavailable"]>;
    uploadOf(ctx: Ctx): Promise<ScannedUpload>;
    // Whether the upload is recorded as a file, so its verdict is kept.
    recorded: boolean;
  },
): { scan?: MediaScan<Ctx> } {
  if (!scanning) return {};
  return {
    scan: {
      scanner: scanning.scanner,
      onUnavailable: kind.onUnavailable,
      onUnscannable: "accept",
      timeoutMs: SCAN_TIMEOUT_MS,
      scanned: async (ctx, outcome) => {
        if (outcome.status !== "infected") {
          if (!kind.recorded) return;
          const { database } = await kind.uploadOf(ctx);
          await scanning.remember(
            database,
            outcome.key,
            verdicts[outcome.status],
          );
          return;
        }
        const { signature, contentType, size } = outcome;
        console.warn(
          `storix-api: an infected upload was refused (${signature})`,
        );
        const upload = await kind.uploadOf(ctx);
        await scanning.auditor.record({
          workspaceId: upload.workspaceId,
          actor: upload.actor,
          action: "file.upload-infected",
          target: upload.target,
          ip: ctx.ip,
          meta: { signature, contentType, size },
        });
      },
    },
  };
}
