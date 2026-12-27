import type { BackupSource } from "@softistx/backup";
import type { openBucket } from "../core/storage/storage.bucket";

export type FilesBucket = Pick<ReturnType<typeof openBucket>, "list" | "open">;

// An object's key can also be the folder of others: a picture is `<key>`, its
// sizes `<key>/<size>`. A folder cannot hold both, so every entry carries a
// suffix: restored, `<key>.blob` is the object `<key>`.
export const ENTRY_SUFFIX = ".blob";

// The files bucket, as it holds it; the ETag is the fingerprint. A backup
// entry carries no content type (docs/deployment.md, "Restore the files").
//
// Temporary, until softistx/data#528
export const filesSource = (bucket: FilesBucket): BackupSource => ({
  kind: "storix-files",
  async *entries() {
    let cursor: string | undefined;
    do {
      const page = await bucket.list(cursor ? { cursor } : {});
      for (const item of page.items) {
        const object = await bucket.open({ key: item.key });
        // Deleted since the listing.
        if (!object) continue;
        try {
          yield {
            name: `${item.key}${ENTRY_SUFFIX}`,
            ...(item.eTag && { fingerprint: item.eTag }),
            open: () => object.stream,
          };
        } finally {
          // Not read when the backup already holds this fingerprint.
          if (!object.stream.locked) await object.stream.cancel();
        }
      }
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  },
});
