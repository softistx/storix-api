import { pictureVersionOf } from "@softistx/alxia-clavix/picture";
import DataLoader from "dataloader";
import type { Context } from "@/http/context";

// One loader per request: every person a response names asks for the version of
// their picture, and the pictures port is asked once for the distinct accounts.
const loaders = new WeakMap<object, DataLoader<string, string | null>>();

// `pictureVersion` of a named person: null when they have no picture, their
// account is gone, the request is not a signed-in account's (a client app gets
// no picture), or the provider cannot answer. A picture is a courtesy of the
// name, never a reason to fail the read.
export function pictureVersionOfAccount(
  accountId: string,
  ctx: Context,
): Promise<string | null> {
  if (!ctx.viewer) return Promise.resolve(null);
  let loader = loaders.get(ctx);
  if (!loader) {
    loader = new DataLoader<string, string | null>(async (ids) => {
      try {
        const users = await ctx.pictures.users(ids);
        return users.map((user) =>
          user instanceof Error ? null : pictureVersionOf(user?.picture),
        );
      } catch {
        return ids.map(() => null);
      }
    });
    loaders.set(ctx, loader);
  }
  return loader.load(accountId);
}
