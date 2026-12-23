import { ObjectId } from "mongodb";
import { store, tenancy } from "@/config/tenancy";
import { workspacesMongo } from "@/core/workspaces";
import { filesMongo } from "@/modules/files/public";
import { retainTrash } from "@/modules/trash/public";
import { type ClientAppView, clientsWorld } from "./client-apps.harness";
import { NODE } from "./nodes.harness";

export const USAGE =
  "id fileId appId app refType refId label url createdAt updatedAt";
export const SET = `mutation($input: SetFileUsageInput!) { setFileUsage(input: $input) { ${USAGE} } }`;
export const REMOVE = `mutation($input: RemoveFileUsageInput!) { removeFileUsage(input: $input) }`;
export const USAGES = `query($fileId: ID, $refType: String, $refId: String, $first: Int! = 50, $after: String) { usages(fileId: $fileId, refType: $refType, refId: $refId, first: $first, after: $after) { usages { ${USAGE} } pageInfo { endCursor hasNextPage } } }`;
export const FILE_USAGES = `query($id: ID!) { node(id: $id) { ... on File { usageCount usages { app refId } } } }`;
export const TRASH_FORCE = `mutation($ids: [ID!]!, $force: Boolean! = false) { trashNodes(ids: $ids, force: $force) { ${NODE} } }`;

export const SCOPES = [
  "FILES_READ",
  "FILES_WRITE",
  "SHARES_WRITE",
  "USAGES_WRITE",
];

// The client-apps world, with apps that may record usages and their files.
export function usagesWorld() {
  const world = clientsWorld();
  const { bound, bind, ask, machine } = world;

  // What one bound app does.
  function appOf(workspace: { id: string }, app: ClientAppView) {
    const run = (query: string, variables?: Record<string, unknown>) =>
      ask(app.clientId, workspace.id, query, variables);
    // A file of the app, in its own folder or in `parentId`.
    const file = async (name: string, parentId = app.rootFolderId) => {
      const body = `${name} ${crypto.randomUUID()}`;
      const up = await machine(app.clientId, workspace.id, "/media/files", {
        method: "PUT",
        body,
        headers: {
          "content-type": "text/plain",
          "content-length": String(body.length),
        },
      });
      const { key } = (await up.json()) as { key: string };
      const added = await run(
        `mutation($input: AddFileInput!) { addFile(input: $input) { id name } }`,
        { input: { key, name, parentId } },
      );
      if (added.errors) throw new Error(JSON.stringify(added.errors));
      return added.data?.["addFile"] as { id: string; name: string };
    };
    const folder = async (name: string, parentId = app.rootFolderId) => {
      const made = await run(
        `mutation($parentId: ID!, $name: String!) { createFolder(parentId: $parentId, name: $name) { id } }`,
        { parentId, name },
      );
      if (made.errors) throw new Error(JSON.stringify(made.errors));
      return made.data?.["createFolder"] as { id: string };
    };
    const use = (fileId: string, refId = "1", more: object = {}) =>
      run(SET, {
        input: {
          fileId,
          refType: "product",
          refId,
          label: `Product ${refId}`,
          ...more,
        },
      });
    const drop = (fileId: string, refId = "1") =>
      run(REMOVE, { input: { fileId, refType: "product", refId } });
    const list = async (variables: Record<string, unknown> = {}) => {
      const result = await run(USAGES, variables);
      if (result.errors) throw new Error(JSON.stringify(result.errors));
      return result.data?.["usages"] as {
        usages: { fileId: string; refId: string; label: string }[];
        pageInfo: { endCursor: string | null; hasNextPage: boolean };
      };
    };
    return { app, run, file, folder, use, drop, list };
  }

  async function app(input: { scopes?: string[]; name?: string } = {}) {
    const { workspace, app } = await bound({ scopes: SCOPES, ...input });
    return { workspace, ...appOf(workspace, app) };
  }

  async function another(
    workspace: Awaited<ReturnType<typeof app>>["workspace"],
    input: { clientId?: string; name?: string } = {},
  ) {
    const second = await bind(workspace, {
      scopes: SCOPES,
      name: "Blog",
      ...input,
    });
    return appOf(workspace, second);
  }

  const mongoOf = async (workspaceId: string) =>
    filesMongo(await store.databaseOf(workspaceId));

  // What the retention job does once everything trashed is old enough: an app
  // purges nothing itself.
  async function purgeAll(workspaceId: string) {
    return retainTrash(
      await mongoOf(workspaceId),
      workspacesMongo(tenancy.core),
      workspaceId,
      { days: 0, now: () => new Date(Date.now() + 86_400_000) },
    );
  }

  // An EDITOR grant no operation can give on an app's folder today: written as
  // stored, so the rule is checked against a person who may trash the file.
  async function grantEditor(
    workspaceId: string,
    nodeId: string,
    memberId: string,
  ) {
    const mongo = await mongoOf(workspaceId);
    await mongo.db.grants.raw.insertOne({
      _id: new ObjectId(),
      nodeId: new ObjectId(nodeId),
      principal: { type: "MEMBER", id: new ObjectId(memberId) },
      role: "EDITOR",
      grantedBy: "spec",
      createdBy: null,
      updatedBy: null,
      deletedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  return { ...world, app, another, purgeAll, grantEditor };
}
