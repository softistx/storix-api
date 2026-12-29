import type { AccountKey } from "@softistx/alxia-operators";
import DataLoader from "dataloader";
import type { Context } from "@/http/context";

// One loader per request: the links of every operator of a list in one read.
const loaders = new WeakMap<object, DataLoader<AccountKey, string | null>>();

// The API's account of an operator: null when none is linked to their identity
// at the provider, or the links cannot be read.
export function operatorAccountId(
  operator: AccountKey,
  ctx: Context,
): Promise<string | null> {
  let loader = loaders.get(ctx);
  if (!loader) {
    loader = new DataLoader<AccountKey, string | null>(async (keys) => {
      try {
        return await ctx.pictures.accountIdsOf(keys);
      } catch {
        return keys.map(() => null);
      }
    });
    loaders.set(ctx, loader);
  }
  return loader.load({ issuer: operator.issuer, subject: operator.subject });
}
