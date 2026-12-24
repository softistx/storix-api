import { defineModule } from "@softistx/alxia-modules";
import { search as codes } from "./search.errors";
import typeDefs from "./search.graphqls" with { type: "text" };
import { searchResolvers } from "./search.resolver";

// The search of a workspace (plan §3.10): one query over the names and tags of
// the nodes and the text of their files, in the caller's scope. It keeps no
// collection of its own.
export const searchModule = defineModule({
  name: "search",
  dependsOn: ["members", "workspaces", "shares", "nodes", "files"],
  codes,
  typeDefs: [typeDefs],
  resolvers: searchResolvers,
});
