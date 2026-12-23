import { clientOwner } from "@/core/clients/owner";
import { listNodes, nodeView, pathTo } from "@/modules/nodes/public";
import { searchNodes } from "@/modules/search/public";
import type { Grant } from "./grant.service";

export interface PageArgs {
  first: number;
  after?: string | null | undefined;
}

export interface NodeArgs extends PageArgs {
  sort?: Parameters<typeof listNodes>[1]["sort"];
}

// The app's space reads as its owner does; what keeps a token inside its
// folder is the node the grant was checked on.
const who = (grant: Grant) => clientOwner(grant.bindingId);

export const listed = (grant: Grant, args: NodeArgs, foldersOnly = false) =>
  listNodes(grant.nodes, {
    ...args,
    parentId: grant.node.id,
    accountId: who(grant),
    foldersOnly,
  });

// The folders from the token's folder down to the granted node, both included,
// and nothing above the token's folder.
export async function pathWithin(grant: Grant) {
  const path = await pathTo(grant.nodes, grant.node.id, who(grant));
  const from = path.findIndex((node) => node.id === grant.folderId);
  return from < 0 ? [] : path.slice(from).map(nodeView);
}

export const searched = (grant: Grant, args: PageArgs & { query: string }) =>
  searchNodes(
    grant.nodes as never,
    {
      query: args.query,
      families: null,
      tags: null,
      folderId: grant.node.id,
      ownership: null,
      modifiedFrom: null,
      modifiedTo: null,
      first: args.first,
      after: args.after,
      who: who(grant),
    } as never,
  );
