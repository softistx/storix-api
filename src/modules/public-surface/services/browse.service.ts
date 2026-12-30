import { clientOwner } from "@/core/clients/owner";
import { blockedKeys, filesMongo, scansOf } from "@/modules/files/public";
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

// The files a token is not shown: pending or infected.
const hidden = (grant: Grant) =>
  blockedKeys(filesMongo(grant.database as never));

// What the antivirus said of the files among these nodes.
export const scansFor = (grant: Grant, nodes: readonly object[]) =>
  scansOf(
    filesMongo(grant.database as never),
    nodes.flatMap((node) =>
      "key" in node && typeof node.key === "string" ? [node.key] : [],
    ),
  );

export const listed = async (
  grant: Grant,
  args: NodeArgs,
  foldersOnly = false,
) =>
  listNodes(grant.nodes, {
    ...args,
    parentId: grant.node.id,
    accountId: who(grant),
    foldersOnly,
    without: await hidden(grant),
  });

// The folders from the token's folder down to the granted node, both included,
// and nothing above the token's folder.
export async function pathWithin(grant: Grant) {
  const path = await pathTo(grant.nodes, grant.node.id, who(grant));
  const from = path.findIndex((node) => node.id === grant.folderId);
  if (from < 0) return [];
  const without = new Set(await hidden(grant));
  return path
    .slice(from)
    .map(nodeView)
    .filter((node) => !("key" in node && without.has(node.key as string)));
}

export const searched = async (
  grant: Grant,
  args: PageArgs & { query: string },
) =>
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
      without: await hidden(grant),
    } as never,
  );
