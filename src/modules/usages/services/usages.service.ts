import { tryObjectId } from "@softistx/mongo";
import type { ObjectId } from "mongodb";
import { currentBindings } from "@/core/clients";
import type { Who } from "@/core/members";
import { inUse, notAFile } from "@/modules/files/public";
import {
  encodeCursor,
  lockTreesOf,
  type NodeDoc,
  nodeFor,
  nodeNotFound,
  nodesMongo,
  sessionOf,
} from "@/modules/nodes/public";
import { rolesOn } from "@/modules/shares/public";
import { type UsageDoc, type UsagesMongo, usagesMongo } from "../models";
import { type AppNames, cursorId } from "../usages.utils";

export const MAX_FILE_USAGES = 100;

export interface UsageRef {
  fileId: string;
  refType: string;
  refId: string;
}

// The client app that writes: its binding and the account that owns its files.
export interface AppWriter {
  app: string;
  accountId: string;
}

// The apps of the workspace whose references count: those not revoked (a
// disabled app's still count, it can be enabled again).
export async function currentApps(
  core: unknown,
  workspaceId: string,
): Promise<AppNames> {
  const bindings = await currentBindings(core, workspaceId);
  return new Map(bindings.map((binding) => [binding.id, binding.name]));
}

// Records that the app uses a file under one of its own references, or renames
// that record. Under the file's tree lock, so a trash or a purge that runs at
// the same time sees it or refuses it. `changed` is false when the record was
// already so. 404 `nodes.errors.not-found` (a file the app does not reach, a
// trashed one included), `files.errors.not-a-file`.
export async function setUsage(
  mongo: UsagesMongo,
  writer: AppWriter,
  input: UsageRef & { label: string; url?: string | null | undefined },
): Promise<{ usage: UsageDoc; file: NodeDoc; changed: boolean }> {
  return mongo.transaction(async (tx) => {
    const nodes = nodesMongo(tx);
    await lockTreesOf(nodes, [input.fileId]);
    const file = await nodeFor(nodes, input.fileId, writer.accountId, "VIEWER");
    if (file.type !== "FILE") throw notAFile();
    const { usages } = usagesMongo(tx).db;
    const key = {
      app: writer.app,
      refType: input.refType,
      refId: input.refId,
      fileId: file._id,
    };
    const fields = { label: input.label, url: input.url ?? null };
    const found = await usages.findFirst(key);
    if (found?.label === fields.label && found.url === fields.url) {
      return { usage: found, file, changed: false };
    }
    await usages.upsert(key, fields);
    const usage = await usages.findFirst(key);
    if (!usage) throw new Error("the usage just written is not found");
    return { usage, file, changed: true };
  });
}

// Forgets one reference of the app to a file it reaches, trashed or not. The
// file is returned when a row went, null when there was none. 404
// `nodes.errors.not-found`.
export async function removeUsage(
  mongo: UsagesMongo,
  writer: AppWriter,
  input: UsageRef,
): Promise<NodeDoc | null> {
  const file = await nodeFor(
    nodesMongo(mongo),
    input.fileId,
    writer.accountId,
    "VIEWER",
    "any",
  );
  const { deletedCount } = await mongo.db.usages.raw.deleteOne({
    app: writer.app,
    refType: input.refType,
    refId: input.refId,
    fileId: file._id,
  });
  return deletedCount > 0 ? file : null;
}

export interface UsagesQuery {
  workspaceId: string;
  // The apps whose rows the caller may see.
  apps: readonly string[];
  who: Who;
  fileId?: string | null | undefined;
  refType?: string | null | undefined;
  refId?: string | null | undefined;
  first: number;
  after?: string | null | undefined;
}

// One page of references, newest first. With a `fileId` the caller must reach
// that live file (404 `nodes.errors.not-found`), unless `ownRows` says the rows
// asked for are the caller's own.
export async function listUsages(
  mongo: UsagesMongo,
  input: UsagesQuery & { ownRows?: boolean },
): Promise<{ items: UsageDoc[]; endCursor: string | null }> {
  const { fileId, refType, refId } = input;
  if (fileId && !input.ownRows) {
    await nodeFor(nodesMongo(mongo), fileId, input.who, "VIEWER");
  }
  const scope = JSON.stringify([
    "usages",
    input.workspaceId,
    input.apps,
    fileId ?? "",
    refType ?? "",
    refId ?? "",
  ]);
  const file = fileId ? tryObjectId(fileId) : null;
  if (fileId && !file) return { items: [], endCursor: null };
  const docs = await mongo.db.usages.findMany({
    filter: {
      app: { $in: [...input.apps] },
      ...(file && { fileId: file }),
      ...(refType && { refType }),
      ...(refId && { refId }),
      ...(input.after && { _id: { $lt: cursorId(scope, input.after) } }),
    } as never,
    sort: { _id: -1 } as never,
    limit: input.first + 1,
  });
  const items = docs.slice(0, input.first);
  const last = items.at(-1);
  return {
    items,
    endCursor:
      last && docs.length > input.first
        ? encodeCursor(scope, [last._id])
        : null,
  };
}

export interface FileUsages {
  // The newest first, `MAX_FILE_USAGES` at most.
  rows: UsageDoc[];
  count: number;
}

// The references of several files in one read, for the files the caller
// reaches: per id and in order, the rows and their count, or
// `nodes.errors.not-found`.
export async function usagesOfFiles(
  mongo: UsagesMongo,
  input: { ids: readonly string[]; who: Who; apps: readonly string[] },
): Promise<(FileUsages | Error)[]> {
  const found = await nodesMongo(mongo).db.nodes.findMany({
    filter: { _id: { $in: input.ids.flatMap((id) => tryObjectId(id) ?? []) } },
  });
  const roles = await rolesOn(
    mongo,
    input.who,
    found.map((node) => ({
      _id: node._id,
      ancestors: node.ancestors,
      ownerId: node.ownerId,
      trashed: node.trashedAt !== null,
    })),
  );
  const reached = found.filter((_, i) => roles[i]);
  const groups = await mongo.db.usages.raw
    .aggregate<{ _id: ObjectId; count: number; rows: ObjectId[] }>([
      {
        $match: {
          fileId: { $in: reached.map((node) => node._id) },
          app: { $in: [...input.apps] },
        },
      },
      { $sort: { _id: -1 } },
      {
        $group: {
          _id: "$fileId",
          count: { $sum: 1 },
          rows: { $firstN: { n: MAX_FILE_USAGES, input: "$_id" } },
        },
      },
    ])
    .toArray();
  const rows = await mongo.db.usages.findMany({
    filter: { _id: { $in: groups.flatMap((group) => group.rows) } } as never,
    sort: { _id: -1 } as never,
  });
  const rowsOf = Map.groupBy(rows, (row) => row.fileId.toHexString());
  const countOf = new Map(
    groups.map((group) => [group._id.toHexString(), group.count]),
  );
  const readable = new Set(reached.map((node) => node.id));
  return input.ids.map((id) =>
    readable.has(id)
      ? { rows: rowsOf.get(id) ?? [], count: countOf.get(id) ?? 0 }
      : nodeNotFound(),
  );
}

// Refuses to trash a file that an app of the workspace uses, alone or under one
// of the folders (409 `files.errors.in-use`). In the trash's transaction.
export async function assertNotUsed(
  tx: unknown,
  core: unknown,
  workspaceId: string,
  tops: readonly NodeDoc[],
): Promise<void> {
  const apps = [...(await currentApps(core, workspaceId)).keys()];
  if (apps.length === 0 || tops.length === 0) return;
  const mongo = usagesMongo(tx);
  const session = sessionOf(nodesMongo(tx));
  const ids = tops.map((top) => top._id);
  const fileIds: ObjectId[] = await nodesMongo(tx).db.nodes.raw.distinct(
    "_id",
    {
      $or: [{ _id: { $in: ids } }, { ancestors: { $in: ids } }],
      type: "FILE",
      trashedAt: null,
    },
    session,
  );
  const used = await mongo.db.usages.raw.findOne(
    { fileId: { $in: fileIds }, app: { $in: apps } },
    session,
  );
  if (used) throw inUse();
}

// Deletes the references to purged nodes, in the purge's transaction.
export async function dropUsages(
  tx: unknown,
  fileIds: readonly ObjectId[],
): Promise<void> {
  const mongo = usagesMongo(tx);
  await mongo.db.usages.raw.deleteMany(
    { fileId: { $in: [...fileIds] } },
    sessionOf(nodesMongo(tx)),
  );
}
