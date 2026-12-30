import { toObjectId, tryObjectId } from "@softistx/mongo";
import { bindingById, bindingOfOwner, isClientOwner } from "@/core/clients";
import { membersMongo, seatOf } from "@/core/members";
import { activeWorkspaceName } from "@/core/workspaces";
import { filesMongo, mayOpenBlob } from "@/modules/files/public";
import { type NodeDoc, nodesMongo } from "@/modules/nodes/public";
import { reaches, roleOn } from "@/modules/shares/public";
import { type LinkDoc, linksCoreMongo, linksMongo } from "../models";
import { grantTtl, statusOf, useIsStale } from "../rules";
import { hashToken, sameHash, stampOf } from "../utils";
import type { LinkGate } from "./gate.service";
import type { GrantRecord } from "./grants.service";

// Everything a visitor's request reaches: no member, no workspace named.
export interface VisitDeps {
  core: unknown;
  databaseOf: (workspaceId: string) => Promise<unknown>;
  gate: LinkGate;
}

// A link that opens something right now.
export interface Visit {
  workspaceId: string;
  database: unknown;
  link: LinkDoc;
  node: NodeDoc;
}

export interface HeldGrant extends Visit {
  grantHash: string;
  record: GrantRecord;
}

// Whether a client app that made a link still may: its binding is live, it
// keeps the sharing scope and the node is in its app space.
async function clientMayShare(
  deps: VisitDeps,
  visit: Omit<Visit, "link">,
  owner: string,
): Promise<boolean> {
  const binding = await bindingById(
    deps.core,
    visit.workspaceId,
    bindingOfOwner(owner),
  );
  return (
    binding?.status === "ACTIVE" &&
    binding.scopes.includes("SHARES_WRITE") &&
    visit.node.ownerId === owner
  );
}

// Whether the account still is a member who owns or edits the node.
async function mayShare(
  deps: VisitDeps,
  visit: Omit<Visit, "link">,
  accountId: string,
): Promise<boolean> {
  if (isClientOwner(accountId)) {
    return clientMayShare(deps, visit, accountId);
  }
  const members = membersMongo(deps.core);
  const seat = await seatOf(members, visit.workspaceId, accountId);
  if (!seat) return false;
  const { node } = visit;
  const role = await roleOn(visit.database, seat, {
    _id: node._id,
    ancestors: node.ancestors,
    ownerId: node.ownerId ?? null,
  });
  return role !== null && reaches(role, "EDITOR");
}

// The linked node, unless it or a folder above it is in the trash.
async function liveNode(database: unknown, nodeId: LinkDoc["nodeId"]) {
  const nodes = nodesMongo(database).db.nodes;
  const node = await nodes.findFirst({ _id: nodeId, trashedAt: null });
  if (!node) return null;
  const trashed = await nodes.findFirst({
    _id: { $in: node.ancestors },
    trashedAt: { $ne: null },
  });
  return trashed ? null : node;
}

// The link a token's hash opens now, checked at each use (never only when it
// was first opened): indexed, the row's own token, not revoked or expired, its
// node out of the trash and both its maker and whoever holds its latest token
// still able to share it. Null for every other case. The download cap is the
// caller's to check: a counted download stays readable.
export async function visitOf(
  deps: VisitDeps,
  tokenHash: string,
): Promise<Visit | null> {
  const index = linksCoreMongo(deps.core).db.linkIndex;
  const entry = await index.findFirst({ tokenHash });
  if (!entry) return null;
  const core = deps.core as Parameters<typeof activeWorkspaceName>[0];
  if ((await activeWorkspaceName(core, entry.workspaceId)) === null) {
    return null;
  }
  const database = await deps.databaseOf(entry.workspaceId);
  const id = tryObjectId(entry.linkId);
  const link = id
    ? await linksMongo(database).db.links.findFirst({ _id: id })
    : undefined;
  if (!link || !sameHash(link.tokenHash, tokenHash)) return null;
  if (statusOf(link, new Date()) !== "ACTIVE") return null;
  const node = await liveNode(database, link.nodeId);
  if (!node) return null;
  // A link on a file that is not to be opened is a link that opens nothing.
  if (
    node.type === "FILE" &&
    !(await mayOpenBlob(filesMongo(database), node.blobKey as string, null))
  ) {
    return null;
  }
  const visit = { workspaceId: entry.workspaceId, database, node };
  for (const accountId of new Set([link.createdBy ?? "", link.issuedBy])) {
    if (!(await mayShare(deps, visit, accountId))) return null;
  }
  return { ...visit, link };
}

// The grant's link, when the grant still holds: the link opens, under the
// token and password the grant was given for. Each use keeps it 30 more
// minutes, never past its end.
export async function heldGrant(
  deps: VisitDeps,
  grant: string | null,
): Promise<HeldGrant | null> {
  if (!grant) return null;
  const grantHash = hashToken(grant);
  const record = await deps.gate.grant(grantHash);
  if (!record) return null;
  const visit = await visitOf(deps, record.tokenHash);
  if (!visit || visit.link.id !== record.linkId) return null;
  if (visit.workspaceId !== record.workspaceId) return null;
  if (!sameHash(stampOf(visit.link.passwordHash), record.stamp)) return null;
  const ttl = grantTtl(new Date(), record.until);
  if (ttl <= 0) return null;
  await deps.gate.saveGrant(grantHash, record, ttl);
  return { ...visit, grantHash, record };
}

// The workspace a grant says it reads in, unchecked: enough to name a key's
// prefix, never to allow a read (`heldGrant` does that).
export async function grantWorkspace(
  gate: LinkGate,
  grant: string | null,
): Promise<string | null> {
  if (!grant) return null;
  const record = await gate.grant(hashToken(grant));
  return record?.workspaceId ?? null;
}

// `lastUsedAt`, at most once a minute.
export async function markUsed(visit: Visit): Promise<void> {
  const now = new Date();
  if (!useIsStale(visit.link.lastUsedAt, now)) return;
  await linksMongo(visit.database).db.links.raw.updateOne(
    { _id: toObjectId(visit.link.id) },
    { $set: { lastUsedAt: now } },
  );
}
