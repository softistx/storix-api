import { type AuditActor, type Auditor, toEvent } from "@/core/audit";
import type { LinkDoc } from "../models";

export interface Done {
  workspaceId: string;
  actor: AuditActor;
  ip: string | null | undefined;
  auditor: Auditor;
}

export type LinkAction =
  "link.create" | "link.update" | "link.reissue" | "link.revoke";

// The event of a link write: the node it opens and the link's id. Never the
// token, its hint or the password.
export const recordLink = (
  done: Done,
  action: LinkAction,
  node: { name: string; type: string } | null,
  link: LinkDoc,
) =>
  done.auditor.record({
    ...toEvent(done),
    action,
    target: {
      type: node?.type ?? "NODE",
      id: link.nodeId.toHexString(),
      name: node?.name ?? "",
    },
    meta: {
      linkId: link.id,
      mode: link.mode,
      expiresAt: link.expiresAt.toISOString(),
      protected: String(link.passwordHash !== null),
    },
  });
