import { connection, core } from "@/config/db";
import { env } from "@/config/env";
import { store } from "@/config/tenancy";
import { linksCoreMongo, linksMongo } from "@/modules/links/models";
import { setup } from "./nodes.harness";
import type { Gql } from "./workspaces.harness";

export const LINK =
  "id nodeId nodeName mode status label hint hasPassword expiresAt revokedAt maxDownloads downloads createdBy createdAt";
export const CREATE_LINK = `mutation($input: CreateShareLinkInput!) { createShareLink(input: $input) { token link { ${LINK} } } }`;
export const UPDATE_LINK = `mutation($id: ID!, $input: UpdateShareLinkInput!) { updateShareLink(id: $id, input: $input) { ${LINK} } }`;
export const REISSUE_LINK = `mutation($id: ID!) { reissueShareLink(id: $id) { token link { ${LINK} } } }`;
export const REVOKE_LINK = `mutation($id: ID!) { revokeShareLink(id: $id) { ${LINK} } }`;
export const LIST_LINKS = `query($first: Int, $after: String) { shareLinks(first: $first, after: $after) { links { ${LINK} } pageInfo { endCursor hasNextPage hasPreviousPage } } }`;
export const NODE_LINKS =
  "query($id: ID!) { node(id: $id) { links { id status } } }";
export const SHARE =
  "mutation($id: ID!, $principal: GrantPrincipalInput!, $role: GrantRole!) { shareNode(id: $id, principal: $principal, role: $role) { id } }";

export interface LinkView {
  id: string;
  nodeId: string;
  nodeName: string | null;
  status: string;
  label: string | null;
  hint: string;
  hasPassword: boolean;
  expiresAt: string;
  maxDownloads: number | null;
}

export interface Created {
  token: string;
  link: LinkView;
}

export const dayFromNow = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();

// A workspace with an owner and a folder of theirs, and members who joined it.
export async function linksArea() {
  const area = await setup();
  const { w, workspace, at, owner } = area;
  const root = await owner.root();
  const folder = await owner.folder(root.id, "Plans");

  async function member(role: "ADMIN" | "MEMBER" = "MEMBER") {
    const { user, memberId } = await w.join(workspace, role);
    return { ...area.as(user), user, memberId };
  }

  // A member the folder is shared with.
  async function grantee(grantRole: "EDITOR" | "VIEWER") {
    const found = await member();
    const shared = await owner.send(SHARE, {
      id: folder.id,
      principal: { type: "MEMBER", id: found.memberId },
      role: grantRole,
    });
    if (shared.errors) throw new Error(JSON.stringify(shared.errors));
    return found;
  }

  async function create(
    as: typeof owner,
    input: Record<string, unknown> = {},
  ): Promise<Created> {
    const result = await as.send(CREATE_LINK, {
      input: { nodeId: folder.id, ...input },
    });
    if (result.errors) throw new Error(JSON.stringify(result.errors));
    return result.data?.["createShareLink"] as Created;
  }

  // What the two databases hold about this workspace's links.
  async function stored() {
    const database = await store.databaseOf(workspace.id);
    return {
      rows: await linksMongo(database).db.links.raw.find({}).toArray(),
      index: await linksCoreMongo(core)
        .db.linkIndex.raw.find({ workspaceId: workspace.id })
        .toArray(),
    };
  }

  return { ...area, at, folder, root, member, grantee, create, stored };
}

export const codeOf = (result: Gql) => result.errors?.[0]?.extensions?.code;

// Every document of the core database and of one workspace's, as one text.
export async function everyDocument(workspaceId: string): Promise<string> {
  const names = [
    env.MONGO_CORE_DATABASE,
    `${env.MONGO_WORKSPACE_PREFIX}${workspaceId}`,
  ];
  const texts: string[] = [];
  for (const name of names) {
    const database = connection.client.db(name);
    for (const { name: collection } of await database
      .listCollections()
      .toArray()) {
      const documents = await database.collection(collection).find().toArray();
      texts.push(`${name}.${collection} ${JSON.stringify(documents)}`);
    }
  }
  return texts.join("\n");
}
