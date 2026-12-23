import type { WorkspaceScope } from "@/core/access/ports";
import type { ClientScope } from "./scopes";

// A verified machine token carrying the integration scope: who the client is,
// before any workspace.
export interface ClientCaller {
  kind: "client";
  clientId: string;
}

// A client with a live binding to the workspace its request names. It reaches
// its app space and nothing else: `accountId` owns those nodes.
export interface ClientAccess {
  clientId: string;
  bindingId: string;
  accountId: string;
  name: string;
  scopes: readonly ClientScope[];
  // The workspace, as a member's scope has it but with no role.
  scope: Omit<WorkspaceScope, "member">;
}
