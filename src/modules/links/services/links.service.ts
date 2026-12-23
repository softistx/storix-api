import { toObjectId, tryObjectId } from "@softistx/mongo";
import { type Settings, settingsOf } from "@/core/workspaces";
import { invalidInput } from "@/i18n/fail";
import { againstPolicy, checkDrop, linkNotFound } from "../links.errors";
import { type LinkDoc, linksCoreMongo, linksMongo } from "../models";
import { acceptList, defaultExpiry, expiryProblem } from "../rules";
import { hashToken, hintOf, newToken } from "../utils";

export interface LinkStores {
  // The workspace's database, and the core one that indexes the tokens.
  database: unknown;
  core: unknown;
  workspaceId: string;
  hasher: { hash(plain: string): Promise<string> };
}

export interface NewLink {
  nodeId: string;
  accountId: string;
  mode: "VIEW" | "DROP";
  // The type of the node, which `nodeId` names.
  nodeType: string;
  maxFiles?: number | null;
  maxBytes?: number | null;
  accept?: readonly string[] | null;
  expiresAt?: Date | null;
  password?: string | null;
  maxDownloads?: number | null;
  label?: string | null;
}

export interface LinkPatch {
  maxFiles?: number | null;
  maxBytes?: number | null;
  accept?: readonly string[] | null;
  expiresAt?: Date | null;
  password?: string | null;
  maxDownloads?: number | null;
  label?: string | null;
}

export interface Issued {
  link: LinkDoc;
  // The plain token: it is answered once and kept nowhere.
  token: string;
}

async function policyOf(stores: LinkStores): Promise<Settings> {
  const settings = await settingsOf(
    stores.core as Parameters<typeof settingsOf>[0],
    stores.workspaceId,
  );
  if (!settings) throw linkNotFound();
  return settings;
}

function checkedExpiry(expiresAt: Date, policy: Settings, now: Date): Date {
  const problem = expiryProblem(expiresAt, now, policy.linkMaxDays);
  if (problem === "past") {
    throw invalidInput([
      { path: "expiresAt", code: "validation.errors.out-of-range" },
    ]);
  }
  if (problem === "too-far") throw againstPolicy("expiresAt");
  return expiresAt;
}

// Makes the index say that `tokenHash` is the link's one token.
async function point(stores: LinkStores, linkId: string, tokenHash: string) {
  const index = linksCoreMongo(stores.core).db.linkIndex;
  const { workspaceId } = stores;
  await index.raw.deleteMany({ workspaceId, linkId });
  await index.create({ workspaceId, linkId, tokenHash });
}

export async function createLink(
  stores: LinkStores,
  input: NewLink,
): Promise<Issued> {
  const now = new Date();
  checkDrop(input, input);
  const policy = await policyOf(stores);
  if (policy.linkPasswordRequired && !input.password) {
    throw againstPolicy("password");
  }
  const expiresAt = input.expiresAt
    ? checkedExpiry(input.expiresAt, policy, now)
    : defaultExpiry(now, policy.linkMaxDays);
  const token = newToken();
  const rows = linksMongo(stores.database).db.links;
  const link = await rows.as(input.accountId).create({
    nodeId: toObjectId(input.nodeId),
    mode: input.mode,
    tokenHash: hashToken(token),
    hint: hintOf(token),
    label: input.label || null,
    passwordHash: input.password
      ? await stores.hasher.hash(input.password)
      : null,
    expiresAt,
    revokedAt: null,
    maxDownloads: input.maxDownloads ?? null,
    downloads: 0,
    lastUsedAt: null,
    issuedBy: input.accountId,
    ...(input.mode === "DROP" && {
      maxFiles: input.maxFiles ?? null,
      maxBytes: input.maxBytes ?? null,
      accept: acceptList(input.accept),
      received: { files: 0, bytes: 0 },
    }),
  });
  try {
    await point(stores, link.id, link.tokenHash);
  } catch (error) {
    await rows.raw.deleteOne({ _id: link._id });
    throw error;
  }
  return { link, token };
}

// The link with this id, revoked or not.
export async function linkOf(database: unknown, id: string): Promise<LinkDoc> {
  const objectId = tryObjectId(id);
  const link = objectId
    ? await linksMongo(database).db.links.findFirst({ _id: objectId })
    : undefined;
  if (!link) throw linkNotFound();
  return link;
}

export async function updateLink(
  stores: LinkStores,
  input: { link: LinkDoc; accountId: string; patch: LinkPatch },
): Promise<LinkDoc> {
  const { link, patch } = input;
  // The mode never changes, and a drop link is of a folder since it was made.
  checkDrop({ mode: link.mode, nodeType: "FOLDER" }, patch);
  const policy = await policyOf(stores);
  const keepsPassword =
    patch.password === undefined ? link.passwordHash : patch.password;
  if (policy.linkPasswordRequired && !keepsPassword) {
    throw againstPolicy("password");
  }
  const set = {
    ...(patch.expiresAt && {
      expiresAt: checkedExpiry(patch.expiresAt, policy, new Date()),
    }),
    ...(patch.password !== undefined && {
      passwordHash: patch.password
        ? await stores.hasher.hash(patch.password)
        : null,
    }),
    ...(patch.maxDownloads !== undefined && {
      maxDownloads: patch.maxDownloads,
    }),
    ...(patch.label !== undefined && { label: patch.label || null }),
    ...(patch.maxFiles !== undefined && { maxFiles: patch.maxFiles }),
    ...(patch.maxBytes !== undefined && { maxBytes: patch.maxBytes }),
    ...(patch.accept !== undefined && { accept: acceptList(patch.accept) }),
  };
  return linksMongo(stores.database)
    .db.links.as(input.accountId)
    .update(link._id, set);
}

// A new token for the link: the previous one stops opening it at once.
export async function reissueLink(
  stores: LinkStores,
  input: { link: LinkDoc; accountId: string },
): Promise<Issued> {
  const policy = await policyOf(stores);
  if (policy.linkPasswordRequired && !input.link.passwordHash) {
    throw againstPolicy("password");
  }
  const token = newToken();
  const link = await linksMongo(stores.database)
    .db.links.as(input.accountId)
    .update(input.link._id, {
      tokenHash: hashToken(token),
      hint: hintOf(token),
      issuedBy: input.accountId,
    });
  await point(stores, link.id, link.tokenHash);
  return { link, token };
}

// Ends a link: the row keeps `revokedAt`, the index entry goes. Revoking a
// revoked link changes nothing (`ended` is false).
export async function revokeLink(
  stores: LinkStores,
  input: { link: LinkDoc; accountId: string },
): Promise<{ link: LinkDoc; ended: boolean }> {
  const { workspaceId } = stores;
  const ended = input.link.revokedAt === null;
  const link = ended
    ? await linksMongo(stores.database)
        .db.links.as(input.accountId)
        .update(input.link._id, { revokedAt: new Date() })
    : input.link;
  await linksCoreMongo(stores.core).db.linkIndex.raw.deleteMany({
    workspaceId,
    linkId: link.id,
  });
  return { link, ended };
}
