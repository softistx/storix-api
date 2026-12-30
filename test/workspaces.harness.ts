import { tenancy, WORKSPACE_HEADER } from "@/config/tenancy";
import { members } from "@/config/wiring";
import { harness } from "@/core/identity/identity.harness";
import { joinWorkspace, resumeJoin } from "@/core/invitations";
import {
  addMember,
  memberJoined,
  membersMongo,
  type WorkspaceRole,
} from "@/core/members";
import { workspacesMongo } from "@/core/workspaces";
import type { Limits } from "@/http/rate-limits";

export { WORKSPACE_HEADER };

type HarnessOptions = NonNullable<Parameters<typeof harness>[0]>;

type User = Awaited<ReturnType<Awaited<ReturnType<typeof harness>>["account"]>>;

export interface Gql {
  data?: Record<string, unknown> | null | undefined;
  errors?: { extensions?: { code?: string } }[] | undefined;
  response: { status: number };
}

type WorldOptions = {
  limits?: Limits;
  media?: HarnessOptions["media"];
  scans?: HarnessOptions["scans"];
  renditions?: HarnessOptions["renditions"];
  extraction?: HarnessOptions["extraction"];
  // The configured AI provider's name and model; none by default.
  ai?: HarnessOptions["ai"];
  // A wiring other than the server's (specs: a listener that fails).
  members?: HarnessOptions["members"];
  teams?: HarnessOptions["teams"];
  audit?: HarnessOptions["audit"];
  translations?: HarnessOptions["translations"];
  links?: HarnessOptions["links"];
  tokens?: HarnessOptions["tokens"];
  client?: HarnessOptions["client"];
  operators?: HarnessOptions["operators"];
  pictures?: HarnessOptions["pictures"];
  // Specs of the invitations: the identity provider, and a join that fails.
  provisionInvitee?: HarnessOptions["provisionInvitee"];
  onAcceptedInvitation?: HarnessOptions["onAcceptedInvitation"];
  onUnjoinedInvitation?: HarnessOptions["onUnjoinedInvitation"];
};

type Harness = Awaited<ReturnType<typeof harness>>;
type Workspace = { id: string; owner: User };

// The identity harness, wired so that an accepted invitation joins its workspace.
function identityHarness(options: WorldOptions) {
  return harness({
    ...(options.limits && { limits: options.limits }),
    ...(options.media && { media: options.media }),
    ...(options.renditions && { renditions: options.renditions }),
    ...(options.extraction && { extraction: options.extraction }),
    ...(options.scans && { scans: options.scans }),
    ...(options.ai && { ai: options.ai }),
    ...(options.members && { members: options.members }),
    ...(options.teams && { teams: options.teams }),
    ...(options.audit && { audit: options.audit }),
    ...(options.translations && { translations: options.translations }),
    ...(options.links && { links: options.links }),
    ...(options.tokens && { tokens: options.tokens }),
    ...(options.client && { client: options.client }),
    ...(options.operators && { operators: options.operators }),
    ...(options.pictures && { pictures: options.pictures }),
    ...(options.provisionInvitee && {
      provisionInvitee: options.provisionInvitee,
    }),
    onAcceptedInvitation:
      options.onAcceptedInvitation ??
      ((accepted) =>
        joinWorkspace(
          membersMongo(tenancy.core),
          accepted,
          options.members ?? members,
        )),
    onUnjoinedInvitation:
      options.onUnjoinedInvitation ??
      ((accepted) =>
        resumeJoin(
          membersMongo(tenancy.core),
          accepted,
          options.members ?? members,
        )),
  });
}

// `send` speaks as a user to one workspace (or none); `codeOf` reads a refusal.
function senders(h: Harness) {
  // `workspace` is the header's value (an id or a slug); undefined sends none.
  async function send(
    user: User | null,
    query: string,
    options: { workspace?: string; variables?: Record<string, unknown> } = {},
  ) {
    const headers: Record<string, string> = { ...(user?.headers ?? {}) };
    if (options.workspace) headers[WORKSPACE_HEADER] = options.workspace;
    const result = await h.client.query<Record<string, never>>(query, {
      ...(options.variables && { variables: options.variables }),
      headers,
    });
    // biome-ignore lint/suspicious/noExplicitAny: a spec reads whatever the query asked for
    return result as unknown as Gql & { data: Record<string, any> | null };
  }

  const codeOf = (result: Gql) => result.errors?.[0]?.extensions?.code;
  return { send, codeOf };
}

type Send = ReturnType<typeof senders>["send"];

// Workspaces created by an account, and members added to them.
function workspaceMakers(h: Harness, send: Send, options: WorldOptions) {
  let sequence = 0;
  const slug = () => `ws-${++sequence}-${crypto.randomUUID().slice(0, 6)}`;

  // A new account creates a workspace and owns it.
  async function workspaceOf(owner?: User) {
    const user = owner ?? (await h.account());
    const name = slug();
    const result = await send(
      user,
      `mutation($input: CreateWorkspaceInput!) { createWorkspace(input: $input) { id slug name myRole } }`,
      { variables: { input: { name: `Name ${name}`, slug: name } } },
    );
    if (result.errors) throw new Error(JSON.stringify(result.errors));
    const created = result.data?.["createWorkspace"] as {
      id: string;
      slug: string;
    };
    return { owner: user, id: created.id, slug: created.slug };
  }

  // A new account that belongs to a workspace with a role; its member id too.
  async function join(workspace: Workspace, role: WorkspaceRole) {
    const user = await h.account();
    const row = await addMember(membersMongo(tenancy.core), {
      workspaceId: workspace.id,
      accountId: user.principal.accountId,
      role,
      actorId: workspace.owner.principal.accountId,
    });
    await memberJoined(options.members ?? members, row);
    return { user, memberId: row.id };
  }

  return { slug, workspaceOf, join };
}

// What a workspace's owner reads or does to it.
function workspaceReaders(send: Send) {
  // The member id of an account in a workspace, read as its owner does.
  async function memberIdOf(workspace: Workspace, account: User) {
    const page = await send(
      workspace.owner,
      "{ members(first: 100) { nodes { id accountId } } }",
      { workspace: workspace.id },
    );
    const nodes = page.data?.["members"].nodes as {
      id: string;
      accountId: string;
    }[];
    const found = nodes.find(
      (n) => n.accountId === account.principal.accountId,
    );
    if (!found) throw new Error("not a member");
    return found.id;
  }

  // Closes a workspace as the tenancy lifecycle does: it is no longer active.
  async function archive(workspace: Workspace) {
    const mongo = workspacesMongo(tenancy.core);
    const doc = await mongo.db.workspaces.findById(workspace.id);
    if (!doc) throw new Error("no such workspace");
    await mongo.db.workspaces
      .as(workspace.owner.principal.accountId)
      .update(workspace.id, { status: "archived", version: doc.version });
  }

  return { memberIdOf, archive };
}

// The identity harness plus workspaces: accounts that own or join workspaces,
// and a `send` that speaks as one of them to one workspace (or none).
export async function world(options: WorldOptions = {}) {
  const h = await identityHarness(options);
  const { send, codeOf } = senders(h);
  return {
    h,
    send,
    codeOf,
    ...workspaceMakers(h, send, options),
    ...workspaceReaders(send),
  };
}
