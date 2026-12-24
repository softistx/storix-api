import DataLoader from "dataloader";
import { requireNodeAccess } from "@/core/access";
import type { Context } from "@/http/context";
import { filesMongo } from "../models";
import { readInsights } from "../services";

interface FileInsight {
  tags: string[];
  description: string;
}

// One loader per request: the files of a page share one `nodes:read` guard and
// one read of `fileInsights` by blob key. Nothing is cached across loads
// (`cache: false`): the AI job may write a row before a later field reads it.
const loaders = new WeakMap<
  object,
  DataLoader<string, FileInsight | undefined>
>();

// What the AI said of the file's current blob, if anything.
export function insightOf(
  file: { key: string },
  ctx: Context,
): Promise<FileInsight | undefined> {
  let loader = loaders.get(ctx);
  if (!loader) {
    loader = new DataLoader<string, FileInsight | undefined>(
      async (keys) => {
        try {
          const { scope } = await requireNodeAccess(ctx, "nodes:read");
          const found = await readInsights(filesMongo(scope.mongo), keys);
          return keys.map((key) => found.get(key));
        } catch (error) {
          return keys.map(() => error as Error);
        }
      },
      { cache: false },
    );
    loaders.set(ctx, loader);
  }
  return loader.load(file.key);
}
