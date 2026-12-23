import { defineModule } from "@softistx/alxia-modules";
import { usages } from "./models";
import typeDefs from "./usages.graphqls" with { type: "text" };
import { usagesResolvers } from "./usages.resolver";

// Where client apps use files (plan §3.7): the references they record, shown on
// the files, and what keeps a used file out of the trash. It owns `usages`.
export const usagesModule = defineModule({
  name: "usages",
  dependsOn: [
    "members",
    "workspaces",
    "audit",
    "shares",
    "nodes",
    "files",
    "client-apps",
  ],
  collections: { usages },
  typeDefs: [typeDefs],
  resolvers: usagesResolvers,
});
