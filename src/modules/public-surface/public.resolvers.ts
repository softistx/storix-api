import type { TokenMode } from "@/modules/client-apps/public";
import { nodeView } from "@/modules/nodes/public";
import {
  listed,
  type NodeArgs,
  pathWithin,
  scansFor,
  searched,
} from "./services/browse.service";
import type { Grant } from "./services/grant.service";
import { usedBy } from "./services/ledger.service";
import {
  addUploaded,
  makeFolder,
  type WriteDeps,
} from "./services/write.service";
import { connection, shown } from "./utils";

export interface PublicContext {
  // The token checked for this mode and node (its folder when left out).
  grant(mode: TokenMode, nodeId?: string | null): Promise<Grant>;
  write: WriteDeps;
}

const folderView = (grant: Grant) =>
  shown(nodeView(grant.node), grant.folderId);

export const publicResolvers = {
  Query: {
    widgetSession: async (_: unknown, __: unknown, ctx: PublicContext) => {
      const grant = await ctx.grant("READ");
      return {
        mode: grant.mode,
        folder: folderView(grant),
        accept: grant.accept,
        maxBytes: grant.maxBytes,
        maxFiles: grant.maxFiles,
        expiresAt: new Date(grant.expiresAt),
      };
    },
    publicNodes: async (
      _: unknown,
      args: NodeArgs & { folderId?: string | null },
      ctx: PublicContext,
    ) => {
      const grant = await ctx.grant("READ", args.folderId);
      const page = await listed(grant, args);
      const views = page.items.map(nodeView);
      const scans = await scansFor(grant, views);
      return connection(
        views.map((node) => shown(node, grant.folderId, scans)),
        page.endCursor,
      );
    },
    publicFolders: async (
      _: unknown,
      args: NodeArgs & { folderId?: string | null },
      ctx: PublicContext,
    ) => {
      const grant = await ctx.grant("READ", args.folderId);
      const page = await listed(grant, args, true);
      const views = page.items.map(nodeView);
      const scans = await scansFor(grant, views);
      return connection(
        views.map((node) => shown(node, grant.folderId, scans)),
        page.endCursor,
      );
    },
    publicNodePath: async (
      _: unknown,
      args: { nodeId?: string | null },
      ctx: PublicContext,
    ) => {
      const grant = await ctx.grant("READ", args.nodeId);
      const path = await pathWithin(grant);
      const scans = await scansFor(grant, path);
      return path.map((node) => shown(node, grant.folderId, scans));
    },
    publicSearch: async (
      _: unknown,
      args: {
        query: string;
        folderId?: string | null;
        first: number;
        after?: string | null;
      },
      ctx: PublicContext,
    ) => {
      const grant = await ctx.grant("READ", args.folderId);
      const found = await searched(grant, args);
      const scans = await scansFor(
        grant,
        found.hits.map((hit) => hit.node),
      );
      return connection(
        found.hits.map((hit) => shown(hit.node, grant.folderId, scans)),
        found.pageInfo.hasNextPage ? found.pageInfo.endCursor : null,
      );
    },
    publicStorage: async (_: unknown, __: unknown, ctx: PublicContext) => {
      const grant = await ctx.grant("READ");
      const used = await usedBy(grant);
      return {
        usedFiles: used.files,
        usedBytes: used.bytes,
        maxFiles: grant.maxFiles,
        maxBytes: grant.maxBytes,
      };
    },
  },
  Mutation: {
    publicAddFile: async (
      _: unknown,
      args: { key: string; name: string; parentId?: string | null },
      ctx: PublicContext,
    ) => {
      const grant = await ctx.grant("UPLOAD", args.parentId);
      const node = await addUploaded(ctx.write, grant, args);
      return shown(node, grant.folderId, await scansFor(grant, [node]));
    },
    publicCreateFolder: async (
      _: unknown,
      args: { name: string; parentId?: string | null },
      ctx: PublicContext,
    ) => {
      const grant = await ctx.grant("UPLOAD", args.parentId);
      const node = await makeFolder(ctx.write, grant, args.name);
      return shown(node, grant.folderId);
    },
  },
};
