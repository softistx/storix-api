import { type FileScan, renditionKindOf } from "@/modules/files/public";
import type { nodeView } from "@/modules/nodes/public";

type NodeView = ReturnType<typeof nodeView>;

// A node as a token sees it: the token's folder has no parent, and a file says
// whether it has previews. The schema declares what of the rest is shown.
export function shown(
  node: NodeView,
  folderId: string,
  scans: ReadonlyMap<string, FileScan> = new Map(),
) {
  const parentId = node.id === folderId ? null : node.parentId;
  if (node.__typename !== "File") {
    return { ...node, __typename: "PublicFolder" as const, parentId };
  }
  return {
    ...node,
    __typename: "PublicFile" as const,
    parentId,
    scan: scans.get(node.key) ?? null,
    hasPreviews:
      node.status === "READY" && renditionKindOf(node.mimeType) !== null,
  };
}

export const connection = <T>(nodes: T[], endCursor: string | null) => ({
  nodes,
  pageInfo: { endCursor, hasNextPage: endCursor !== null },
});
