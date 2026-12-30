import { tryObjectId } from "@softistx/mongo";
import { rateLimited } from "@/i18n/fail";
import { blockedKeys, filesMongo, scansOf } from "@/modules/files/public";
import { listChildren, nodesMongo } from "@/modules/nodes/public";
import { linkLocked, linkNotFound, wrongPassword } from "../links.errors";
import { exhausted, grantEnd, grantTtl } from "../rules";
import {
  dropLimitsView,
  hashToken,
  linkNodeView,
  newToken,
  stampOf,
} from "../utils";
import { heldGrant, markUsed, type VisitDeps, visitOf } from "./visit.service";

export const PASSWORD_MAX = 200;

export interface VisitorDeps extends VisitDeps {
  hasher: { verify(plain: string, hash: string): Promise<boolean> };
}

export interface Visitor {
  token: string;
  ip: string;
  // The grant the request carries, if any.
  grant: string | null;
}

// The link a token resolves to for an anonymous caller: counted against the
// address first, and the one 404 for whatever cannot be opened.
async function resolved(deps: VisitDeps, visitor: Visitor) {
  const wait = await deps.gate.resolve(visitor.ip);
  if (wait > 0) throw rateLimited(wait);
  const visit = await visitOf(deps, hashToken(visitor.token));
  if (!visit || exhausted(visit.link)) throw linkNotFound();
  return visit;
}

// What anyone holding the token learns. Behind a password, nothing of the node
// until the request's grant is this link's.
export async function publicLink(deps: VisitDeps, visitor: Visitor) {
  const visit = await resolved(deps, visitor);
  const passwordRequired = visit.link.passwordHash !== null;
  const drop = visit.link.mode === "DROP";
  const held =
    passwordRequired || drop ? await heldGrant(deps, visitor.grant) : null;
  const open =
    !passwordRequired || held?.record.tokenHash === visit.link.tokenHash;
  const locked = open
    ? 0
    : await deps.gate.lockedFor(visit.link.id, visitor.ip);
  if (open) await markUsed(visit);
  return {
    passwordRequired,
    retryAfter: locked > 0 ? locked : null,
    node: open
      ? linkNodeView(
          visit.node,
          await scansOf(
            filesMongo(visit.database),
            visit.node.blobKey ? [visit.node.blobKey] : [],
          ),
        )
      : null,
    mode: visit.link.mode,
    // What a form needs, to the holder of this link's grant alone.
    drop:
      drop && held?.record.tokenHash === visit.link.tokenHash
        ? dropLimitsView(visit.link)
        : null,
  };
}

// Passes the link's password, or nothing for a link without one, and answers
// a new grant. Opening is a read: a suspended workspace's links still open.
export async function openLink(
  deps: VisitorDeps,
  visitor: Visitor & { password: string | null },
) {
  const visit = await resolved(deps, visitor);
  const { link } = visit;
  if (link.passwordHash !== null) {
    const { password, ip } = visitor;
    if (!password) throw wrongPassword();
    // Counted before it is verified: nothing is verified while locked.
    const attempt = await deps.gate.attempt(link.id, ip);
    if (!attempt.allowed) throw linkLocked(attempt.retryAfter);
    const right =
      password.length <= PASSWORD_MAX &&
      (await deps.hasher.verify(password, link.passwordHash));
    if (!right) throw wrongPassword();
    await attempt.forgive();
  }
  const now = new Date();
  const until = grantEnd(now, link.expiresAt);
  const ttl = grantTtl(now, until);
  if (ttl <= 0) throw linkNotFound();
  const grant = newToken();
  await deps.gate.saveGrant(
    hashToken(grant),
    {
      workspaceId: visit.workspaceId,
      linkId: link.id,
      tokenHash: link.tokenHash,
      stamp: stampOf(link.passwordHash),
      until,
    },
    ttl,
  );
  await markUsed(visit);
  return { grant, expiresAt: new Date(until) };
}

// One page of a folder of the link: the linked folder, or one inside it.
export async function browseLink(
  deps: VisitDeps,
  input: {
    token: string;
    grant: string | null;
    parentId: string | null | undefined;
    first: number;
    after: string | null | undefined;
  },
) {
  const held = await heldGrant(deps, input.grant);
  if (!held || held.record.tokenHash !== hashToken(input.token)) {
    throw linkNotFound();
  }
  // A drop link lists nothing.
  if (held.link.mode === "DROP" || exhausted(held.link)) throw linkNotFound();
  const nodes = nodesMongo(held.database);
  let parent = held.node;
  if (input.parentId) {
    const _id = tryObjectId(input.parentId);
    const inside = _id
      ? await nodes.db.nodes.findFirst({
          _id,
          trashedAt: null,
          $or: [{ _id: held.link.nodeId }, { ancestors: held.link.nodeId }],
        })
      : undefined;
    if (!inside) throw linkNotFound();
    parent = inside;
  }
  if (parent.type !== "FOLDER") throw linkNotFound();
  const files = filesMongo(held.database);
  const page = await listChildren(nodes, {
    without: await blockedKeys(files),
    parent: parent._id,
    scope: `link:${held.link.id}:${parent.id}`,
    first: input.first,
    after: input.after,
  });
  await markUsed(held);
  const scans = await scansOf(
    files,
    page.items.flatMap((node) => node.blobKey ?? []),
  );
  return {
    nodes: page.items.map((node) => linkNodeView(node, scans)),
    pageInfo: {
      startCursor: null,
      endCursor: page.endCursor,
      hasNextPage: page.endCursor !== null,
      hasPreviousPage: Boolean(input.after),
    },
  };
}
