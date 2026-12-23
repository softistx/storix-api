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
});

export type ShareLinkView = ReturnType<typeof linkView>;
