import { ObjectId } from "mongodb";
import { store, tenancy } from "@/config/tenancy";
import { addUsage, workspacesMongo } from "@/core/workspaces";
import { nodesMongo } from "@/modules/nodes/public";
import { type NodeView, setup } from "./nodes.harness";
import { SHARE, UNSHARE } from "./shares.harness";

export const SEARCH = `query($query: String!, $filter: SearchFilter, $first: Int, $after: String) {
  search(query: $query, filter: $filter, first: $first, after: $after) {
    hits { node { id name } matchedIn snippet parent { id name } }
    pageInfo { endCursor hasNextPage hasPreviousPage }
  }
}`;
const TRASH = `mutation($ids: [ID!]!) { trashNodes(ids: $ids) { id } }`;
const TEAM = `mutation($name: String!) { createTeam(name: $name) { id } }`;
const SET_TEAM = `mutation($id: ID!, $ids: [ID!]!) { setTeamMembers(id: $id, memberIds: $ids) { id } }`;

export interface Hit {
  node: { id: string; name: string };
  matchedIn: "NAME" | "TAG" | "CONTENT";
  snippet: string | null;
  parent: { id: string; name: string } | null;
}

export interface SearchPageView {
  hits: Hit[];
  pageInfo: {
    endCursor: string | null;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}

export interface FileRow {
  tags?: string[];
  family?: string;
  updatedAt?: Date;
}

// A workspace, its owner's root, files written straight to the database (the
// search reads only the nodes, so no storage is needed) and the calls of the
// spec.
export async function searchArea() {
  const s = await setup();
  const { w, workspace, owner } = s;
  const mongo = nodesMongo(await store.databaseOf(workspace.id));
  const root = await owner.root();
  const ownerAccount = workspace.owner.principal.accountId;
  type User = typeof workspace.owner;

  const row = (parent: NodeView, name: string, extra: FileRow = {}) => {
    const updatedAt = extra.updatedAt ?? new Date();
    return {
      _id: new ObjectId(),
      type: "FILE",
      name,
      parentId: new ObjectId(parent.id),
      ancestors: [...parent.ancestors, parent.id].map((a) => new ObjectId(a)),
      ownerId: ownerAccount,
      spaceId: null,
      trashedAt: null,
      mimeType: "text/plain",
      size: 1,
      family: extra.family ?? "DOCUMENT",
      tags: extra.tags ?? [],
      meta: {},
      status: "READY",
      version: 0,
      createdAt: updatedAt,
      updatedAt,
    };
  };
  const insert = (rows: ReturnType<typeof row>[]) =>
    mongo.db.nodes.raw.insertMany(rows as never, {
      bypassDocumentValidation: true,
    });
  const file = async (parent: NodeView, name: string, extra?: FileRow) => {
    const doc = row(parent, name, extra);
    await insert([doc]);
    // Counted like a recorded file, so that trashing it can move its bytes.
    await addUsage(workspacesMongo(tenancy.core), workspace.id, {
      bytes: doc.size,
      files: 1,
    });
    return doc._id.toHexString();
  };

  const call = async <T>(
    user: User,
    query: string,
    variables?: Record<string, unknown>,
    at = workspace.id,
  ) => {
    const result = await w.send(user, query, {
      workspace: at,
      ...(variables && { variables }),
    });
    if (result.errors) throw new Error(JSON.stringify(result.errors));
    return result.data as T;
  };
  const send = (user: User, variables: Record<string, unknown>) =>
    w.send(user, SEARCH, { workspace: workspace.id, variables });
  const search = async (
    user: User,
    query: string,
    variables: Record<string, unknown> = {},
  ): Promise<SearchPageView> => {
    const data = await call<{ search: SearchPageView }>(user, SEARCH, {
      query,
      ...variables,
    });
    return data.search;
  };
  const names = async (
    user: User,
    query: string,
    variables?: Record<string, unknown>,
  ) => (await search(user, query, variables)).hits.map((h) => h.node.name);

  const share = async (
    id: string,
    type: "MEMBER" | "TEAM",
    principalId: string,
  ): Promise<string> => {
    const data = await call<{ shareNode: { id: string } }>(
      workspace.owner,
      SHARE,
      { id, principal: { type, id: principalId }, role: "VIEWER" },
    );
    return data.shareNode.id;
  };
  const unshare = (id: string, grantId: string) =>
    call(workspace.owner, UNSHARE, { id, grantId });
  const team = async (memberIds: string[]): Promise<string> => {
    const { createTeam } = await call<{ createTeam: { id: string } }>(
      workspace.owner,
      TEAM,
      { name: "Readers" },
    );
    await call(workspace.owner, SET_TEAM, {
      id: createTeam.id,
      ids: memberIds,
    });
    return createTeam.id;
  };
  const trash = (id: string) => call(workspace.owner, TRASH, { ids: [id] });

  return {
    ...s,
    mongo,
    root,
    row,
    insert,
    file,
    send,
    search,
    names,
    share,
    unshare,
    team,
    trash,
    w,
  };
}
