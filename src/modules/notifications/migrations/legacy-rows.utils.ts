import type { ObjectId } from "mongodb";
import { RECIPIENT_ISSUER } from "../utils";

// Frozen with the migration that uses them: the rows as the old collections
// held them, and the documents @softistx/notify-mongo stores.

export interface OldNotice {
  _id: ObjectId;
  accountId: string;
  workspaceId: ObjectId;
  kind: "SHARED" | "ROLE_CHANGED" | "QUOTA_THRESHOLD";
  actorId?: string | null;
  nodeId?: ObjectId | null;
  nodeName?: string | null;
  role?: "VIEWER" | "EDITOR" | null;
  percent?: number | null;
  readAt?: Date | null;
  createdAt?: Date;
}

export interface OldMails {
  accountId: string;
  mails: boolean;
}

const typeOfKind = {
  SHARED: "share",
  ROLE_CHANGED: "role-changed",
  QUOTA_THRESHOLD: "quota",
} as const;

// The old row keeps its id, its read state and its date.
export function noticeOf(
  row: OldNotice,
  context: {
    seq: ObjectId;
    workspace?: string | undefined;
    actor?: string | undefined;
  },
) {
  const values = {
    workspaceId: row.workspaceId.toHexString(),
    workspace: context.workspace,
    actorId: row.actorId,
    actor: context.actor,
    nodeId: row.nodeId?.toHexString(),
    node: row.nodeName,
    role: row.role,
    percent: row.percent,
  };
  const createdAt = row.createdAt ?? row._id.getTimestamp();
  return {
    _id: row._id.toHexString(),
    iss: RECIPIENT_ISSUER,
    sub: row.accountId,
    type: typeOfKind[row.kind],
    ref: values.nodeId ?? values.workspaceId,
    data: Object.fromEntries(
      Object.entries(values).filter(
        ([, value]) => value !== null && value !== undefined,
      ),
    ),
    inApp: true,
    readAt: row.readAt ?? null,
    createdAt,
    seq: context.seq,
  };
}

// Only an account that turned its mails off needs a document: the catalogue's
// defaults send them. `t:<type>` is how the store keys a type's override.
export function preferenceOf(row: Pick<OldMails, "accountId">) {
  const off = { mail: false };
  return {
    _id: JSON.stringify([RECIPIENT_ISSUER, row.accountId]),
    iss: RECIPIENT_ISSUER,
    sub: row.accountId,
    showPreviews: false,
    overrides: { "t:share": off, "t:role-changed": off, "t:quota": off },
  };
}
