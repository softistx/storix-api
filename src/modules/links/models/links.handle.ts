import type {
  CollectionsOf,
  ModuleCoreHandle,
  ModuleHandle,
} from "@softistx/alxia-modules";
import type { Mongo } from "@softistx/mongo";
import type { core } from "../../../config/db";

// The module's handle on a workspace's database: its own collection only.
export type LinksMongo = ModuleHandle<
  "links",
  Mongo<{ collections: CollectionsOf }>
>;

// Its handle on the core database: the token index only.
export type LinksCoreMongo = ModuleCoreHandle<"links", typeof core>;

export type LinkDoc = Awaited<ReturnType<LinksMongo["db"]["links"]["getById"]>>;

// The one place a database becomes the module's typed handle (a scope's `mongo`
// and another module's transaction are plain records to the compiler).
export const linksMongo = (database: unknown): LinksMongo =>
  database as LinksMongo;

export const linksCoreMongo = (database: unknown): LinksCoreMongo =>
  database as LinksCoreMongo;
