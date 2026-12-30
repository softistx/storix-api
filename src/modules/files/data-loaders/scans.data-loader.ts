import DataLoader from "dataloader";
import { requireNodeAccess } from "@/core/access";
import type { Context } from "@/http/context";
import { filesMongo } from "../models";
import type { FileScan } from "../rules";
import { scansOf } from "../services";

// One loader per request: every file and version of a page asks what the
// antivirus said of its blob, and the `nodes:read` guard and the one read of
// `blobs` run once for the distinct keys. Nothing is cached across loads
// (`cache: false`): a mutation may record a blob before a later field reads it.
const loaders = new WeakMap<object, DataLoader<string, FileScan | null>>();

// `File.scan` and `FileVersion.scan`: null for a blob never scanned.
export function scanOf(
  held: { key: string },
  ctx: Context,
): Promise<FileScan | null> {
  let loader = loaders.get(ctx);
  if (!loader) {
    loader = new DataLoader<string, FileScan | null>(
      async (keys) => {
        try {
          const { scope } = await requireNodeAccess(ctx, "nodes:read");
          const scans = await scansOf(filesMongo(scope.mongo), keys);
          return keys.map((key) => scans.get(key) ?? null);
        } catch (error) {
          return keys.map(() => error as Error);
        }
      },
      { cache: false },
    );
    loaders.set(ctx, loader);
  }
  return loader.load(held.key);
}
