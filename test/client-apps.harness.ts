import { afterAll, beforeAll } from "bun:test";
import { API } from "@/config/clavix.harness";
import { fakeClavix } from "@/core/identity/identity.clavix.harness";
import { clientHeader } from "@/http/csrf";
import type { Limits } from "@/http/rate-limits";
import { createTokenStore } from "@/modules/client-apps/public";
import { filesWorld, type User } from "./files.harness";
import { type Gql, WORKSPACE_HEADER } from "./workspaces.harness";

export const APP =
  "id clientId name scopes allowedOrigins status rootFolderId version grantedBy revokedBy revokedAt lastUsedAt";
export const BIND = `mutation($input: CreateClientAppInput!) { createClientApp(input: $input) { ${APP} } }`;
export const CHANGE = `mutation($id: ID!, $input: UpdateClientAppInput!) { updateClientApp(id: $id, input: $input) { ${APP} } }`;
export const REVOKE = `mutation($id: ID!) { revokeClientApp(id: $id) { ${APP} } }`;
export const APPS = `{ clientApps { ${APP} } }`;

export interface ClientAppView {
  id: string;
  clientId: string;
  name: string;
  scopes: string[];
  allowedOrigins: string[];
  status: string;
  rootFolderId: string;
  version: number;
  grantedBy: string;
  revokedBy: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

type Clavix = Awaited<ReturnType<typeof fakeClavix>>;
type Result = Gql & {
  // biome-ignore lint/suspicious/noExplicitAny: a spec reads whatever the query asked for
  data: Record<string, any> | null;
  errors?: { extensions?: { code?: string; params?: unknown } }[];
};

// The files world, plus a fake identity provider whose machine clients call the
// same app with DPoP-bound tokens. People keep the specs' own bearer tokens.
export function clientsWorld(
  options: {
    limits?: Limits;
    tokens?: NonNullable<Parameters<typeof filesWorld>[0]>["tokens"];
    scanner?: NonNullable<Parameters<typeof filesWorld>[0]>["scanner"];
    scans?: NonNullable<Parameters<typeof filesWorld>[0]>["scans"];
  } = {},
) {
  const provider = {} as { current: Clavix };
  const files = filesWorld({
    ...options,
    tokens: options.tokens ?? createTokenStore,
    client: async (request) =>
      request.headers.get("authorization")?.startsWith("Bearer spec-")
        ? null
        : provider.current.identity.client(request),
  });
  beforeAll(async () => {
    provider.current = await fakeClavix();
  });
  afterAll(() => provider.current?.stop());

  // A request of the machine client `clientId`, as it signs one.
  async function machine(
    clientId: string,
    workspace: string | undefined,
    path: string,
    init: {
      method?: string;
      body?: BodyInit;
      headers?: Record<string, string>;
      claims?: Record<string, unknown>;
    } = {},
  ) {
    const url = `${API}${path}`;
    const method = init.method ?? "GET";
    const signed = await provider.current.signedIn(url, method, {
      sub: clientId,
      client_id: clientId,
      scope: "storix:integration",
      ...init.claims,
    });
    return files.ctx.w.h.app.fetch(
      new Request(url, {
        method,
        ...(init.body !== undefined && { body: init.body }),
        headers: {
          ...signed,
          ...(workspace && { [WORKSPACE_HEADER]: workspace }),
          ...init.headers,
        },
      }),
    );
  }

  // A GraphQL operation of a machine client.
  async function ask(
    clientId: string,
    workspace: string | undefined,
    query: string,
    variables?: Record<string, unknown>,
    claims?: Record<string, unknown>,
  ): Promise<Result> {
    const response = await machine(clientId, workspace, "/graphql", {
      method: "POST",
      body: JSON.stringify({ query, variables }),
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        [clientHeader]: "spec",
      },
      ...(claims && { claims }),
    });
    const body = (await response.json()) as Omit<Result, "response">;
    return { ...body, response };
  }

  // A workspace, and a client bound to it by its owner.
  async function bound(
    input: { scopes?: string[]; clientId?: string; name?: string } = {},
  ) {
    const workspace = await files.ctx.w.workspaceOf();
    const app = await bind(workspace, input);
    return { workspace, app };
  }

  async function bind(
    workspace: { id: string; owner: User },
    input: {
      scopes?: string[];
      clientId?: string;
      name?: string;
    } = {},
  ) {
    const clientId = input.clientId ?? `app-${crypto.randomUUID()}`;
    const result = await files.ctx.w.send(workspace.owner, BIND, {
      workspace: workspace.id,
      variables: {
        input: {
          clientId,
          name: input.name ?? "Shop",
          scopes: input.scopes ?? ["FILES_READ", "FILES_WRITE", "SHARES_WRITE"],
        },
      },
    });
    if (result.errors) throw new Error(JSON.stringify(result.errors));
    return result.data?.["createClientApp"] as ClientAppView;
  }

  const codeOf = (result: Gql) => result.errors?.[0]?.extensions?.code;

  return { ...files, provider, machine, ask, bound, bind, codeOf };
}
