import { defineModule } from "@softistx/alxia-modules";
import { platform as codes } from "./platform.errors";
import typeDefs from "./platform.graphqls" with { type: "text" };
import { platformResolvers } from "./resolvers";

// The platform console: its operators, their invitations, the append-only
// platform log and the workspaces they run. Its collections belong to
// `@softistx/alxia-operators`, which creates them itself; it grants nothing
// inside a workspace, so it owns no permission of one.
export const platformModule = defineModule({
  name: "platform",
  dependsOn: ["identity", "members", "workspaces"],
  codes: [...codes],
  typeDefs: [typeDefs],
  resolvers: platformResolvers,
});
