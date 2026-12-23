import type { CollectionsOf, ModuleHandle } from "@softistx/alxia-modules";
import type { Mongo } from "@softistx/mongo";

// The module's handle on a workspace's database: its own collection only.
export type UsagesMongo = ModuleHandle<
  "usages",
  Mongo<{ collections: CollectionsOf }>
>;

export type UsageDoc = Awaited<
  ReturnType<UsagesMongo["db"]["usages"]["getById"]>
>;

// The one place a database becomes the module's typed handle (a scope's `mongo`
// and another module's transaction are plain records to the compiler).
export const usagesMongo = (database: unknown): UsagesMongo =>
  database as UsagesMongo;
