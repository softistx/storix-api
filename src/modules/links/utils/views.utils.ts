import { FILES_MAX_BYTES } from "@/core/storage";
import type { FileScan } from "@/modules/files/public";
import { fileView, type NodeDoc } from "@/modules/nodes/public";
import type { LinkDoc } from "../models";
import { statusOf } from "../rules";

// A link as the API says it: never its token or a hash.
export const linkView = (link: LinkDoc, now = new Date()) => ({
  id: link.id,
  nodeId: link.nodeId.toHexString(),
  mode: link.mode,
  status: statusOf(link, now),
  label: link.label,
  hint: link.hint,
  hasPassword: link.passwordHash !== null,
  expiresAt: link.expiresAt,
  revokedAt: link.revokedAt,
  maxDownloads: link.maxDownloads,
  downloads: link.downloads,
  lastUsedAt: link.lastUsedAt,
  createdBy: link.createdBy ?? "",
  createdAt: link.createdAt,
  maxFiles: link.maxFiles ?? null,
  maxBytes: link.maxBytes ?? null,
  accept: link.accept ?? [],
  received:
    link.mode === "DROP" ? (link.received ?? { files: 0, bytes: 0 }) : null,
});

export type ShareLinkView = ReturnType<typeof linkView>;

// A node as a link's visitor sees it: its name, what it is and, for a file,
// what /link-media serves. No owner, path, tag or team field.
export const linkNodeView = (
  node: NodeDoc,
  scans: ReadonlyMap<string, FileScan> = new Map(),
) => {
  const file = node.type === "FILE" ? fileView(node) : null;
  return {
    id: node.id,
    type: node.type,
    name: node.name,
    size: file?.size ?? null,
    mimeType: file?.mimeType ?? null,
    key: file?.key ?? null,
    cropsKey: file?.cropsKey ?? null,
    status: file?.status ?? null,
    cropsStatus: file?.cropsStatus ?? null,
    scan: (node.blobKey && scans.get(node.blobKey)) || null,
    updatedAt: node.updatedAt,
  };
};

// What a visitor's upload form needs of a drop link; no figure of what it has
// received or of the workspace's quota.
export const dropLimitsView = (link: LinkDoc) => ({
  maxFiles: link.maxFiles ?? null,
  maxBytes: link.maxBytes ?? null,
  accept: link.accept ?? [],
  maxFileBytes: FILES_MAX_BYTES,
});
