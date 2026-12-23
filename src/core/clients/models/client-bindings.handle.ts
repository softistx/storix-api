import type { Mongo } from "@softistx/mongo";
import type { clientBindings } from "./client-bindings.model";

export type ClientsMongo = Mongo<{
  collections: { clientBindings: typeof clientBindings };
}>;

export const clientsMongo = (core: unknown): ClientsMongo =>
  core as ClientsMongo;

export type BindingDoc = NonNullable<
  Awaited<ReturnType<ClientsMongo["db"]["clientBindings"]["findFirst"]>>
>;
