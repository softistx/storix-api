import DataLoader from "dataloader";
import { requireWorkspacePermission } from "@/core/access";
import type { Context } from "@/http/context";
import { nodesMongo } from "@/modules/nodes/public";
import type { LinkDoc } from "../models";
import { linksOnNodes } from "../services";

export interface LinkLoaders {
  onNode: DataLoader<string, LinkDoc[]>;
  // The node a link opens, trashed or not; null when it is gone.
  node: DataLoader<string, NamedNode | null>;
}

export interface NamedNode {
  id: string;
  name: string;
  ancestors: string[];
  ownerId: string | null;
  trashedAt: Date | null;
}

const loaders = new WeakMap<object, Promise<LinkLoaders>>();

// The loaders of this request: the links of a page of nodes are one read, and
// so are the nodes of a page of links.
export function linkLoadersOf(ctx: Context): Promise<LinkLoaders> {
  const found = loaders.get(ctx);
  if (found) return found;
  const built = (async (): Promise<LinkLoaders> => {
    const { scope } = await requireWorkspacePermission(ctx, "nodes:read");
    return {
      onNode: new DataLoader((ids) => linksOnNodes(scope.mongo, ids)),
      node: new DataLoader(async (ids) => {
        const nodes = await nodesMongo(scope.mongo).db.nodes.findMany({
          filter: { _id: { $in: [...ids] } },
        });
        const byId = new Map(
          nodes.map((node) => [
            node.id,
            {
              id: node.id,
              name: node.name,
              ancestors: node.ancestors.map((id) => id.toHexString()),
              ownerId: node.ownerId,
              trashedAt: node.trashedAt,
            },
          ]),
        );
        return ids.map((id) => byId.get(id) ?? null);
      }),
    };
  })();
  loaders.set(ctx, built);
  return built;
}
