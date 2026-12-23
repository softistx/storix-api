import { defineModule } from "@softistx/alxia-modules";
import { tokenUploads } from "./models/token-uploads.model";
import { publicSurface as codes } from "./public-surface.errors";

// What a consumer's page calls with a scoped token (plan §3.12): HTTP routes of
// its own (src/app.ts), nothing in the API's schema.
export const publicSurfaceModule = defineModule({
  name: "public-surface",
  dependsOn: [
    "client-apps",
    "nodes",
    "files",
    "search",
    "workspaces",
    "audit",
    "storage",
  ],
  collections: { tokenUploads },
  codes,
});
