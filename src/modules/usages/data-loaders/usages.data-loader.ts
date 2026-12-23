import DataLoader from "dataloader";
import { requireNodeAccess } from "@/core/access";
import { callerSeat } from "@/core/members";
import type { Context } from "@/http/context";
import { usagesMongo } from "../models";
import { currentApps, usagesOfFiles } from "../services";
import { type UsageView, usageView } from "../usages.utils";

export interface FileUsageSummary {
  usages: UsageView[];
  count: number;
}

// One loader per request: the files of a page ask for their references, and the
// guard and the reads run once for the distinct files. A client app sees its
// own references only; a person who reads the file sees those of every app that
// is not revoked. A file the caller cannot read is its own error. Nothing is
// cached across loads (`cache: false`): a mutation of the request may change a
// file's references before a later field reads them.
const loaders = new WeakMap<object, DataLoader<string, FileUsageSummary>>();

// `File.usages` and `File.usageCount`.
export function usagesOf(
  file: { id: string },
  ctx: Context,
): Promise<FileUsageSummary> {
  let loader = loaders.get(ctx);
  if (!loader) {
    loader = new DataLoader<string, FileUsageSummary>(
      async (ids) => {
        try {
          const { principal, scope } = await requireNodeAccess(
            ctx,
            "nodes:read",
          );
          const apps = ctx.client
            ? new Map([[ctx.client.bindingId, ctx.client.name]])
            : await currentApps(scope.core, scope.tenant.id);
          const found = await usagesOfFiles(usagesMongo(scope.mongo), {
            ids,
            who: await callerSeat(scope, principal.accountId),
            apps: [...apps.keys()],
          });
          return found.map((entry) =>
            entry instanceof Error
              ? entry
              : {
                  usages: entry.rows.map((row) => usageView(row, apps)),
                  count: entry.count,
                },
          );
        } catch (error) {
          return ids.map(() => error as Error);
        }
      },
      { cache: false },
    );
    loaders.set(ctx, loader);
  }
  return loader.load(file.id);
}
