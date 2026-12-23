import type { CollectionsOf, ModuleHandle } from "@softistx/alxia-modules";
import type { Mongo } from "@softistx/mongo";
import type { tokenUploads } from "./token-uploads.model";

// The module's handle on a workspace's database: its own collection only.
export type PublicMongo = ModuleHandle<
  "public-surface",
  Mongo<{ collections: CollectionsOf }>
>;

export type TokenUploadsCollection = typeof tokenUploads;

export const publicMongo = (database: unknown) => database as PublicMongo;
