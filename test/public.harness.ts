import { clientsWorld } from "./client-apps.harness";
import { mintingClient } from "./tokens.harness";

export const ORIGIN = "https://a.example";

// biome-ignore lint/suspicious/noExplicitAny: a spec reads whatever it asked for
type Data = Record<string, any>;

export interface Answer {
  status: number;
  headers: Headers;
  data: Data | null;
  code: string | undefined;
}

// The public surface over a real Mongo, Redis and storage: apps that mint
// tokens, and a page that calls /public with them.
export function publicWorld(
  options: NonNullable<Parameters<typeof clientsWorld>[0]> = {},
) {
  const world = clientsWorld(options);
  const client = mintingClient(world);

  const send = (path: string, init: RequestInit = {}) =>
    world.ctx.w.h.app.fetch(new Request(`http://localhost${path}`, init));

  const headersOf = (token: string, origin: string | null) => ({
    ...(token && { authorization: `Bearer ${token}` }),
    ...(origin !== null && { origin }),
  });

  // Any body to /public/graphql.
  async function post(
    token: string,
    body: unknown,
    origin: string | null = ORIGIN,
  ): Promise<Answer> {
    const response = await send("/public/graphql", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...headersOf(token, origin),
      },
      body: JSON.stringify(body),
    });
    const answer = (await response.json()) as {
      data?: Data | null;
      errors?: { extensions?: { code?: string } }[];
    };
    return {
      status: response.status,
      headers: response.headers,
      data: answer.data ?? null,
      code: answer.errors?.[0]?.extensions?.code,
    };
  }

  // A persisted operation.
  const call = (
    token: string,
    id: string,
    variables?: Record<string, unknown>,
    origin?: string | null,
  ) => post(token, { id, variables }, origin);

  const upload = (
    token: string,
    body: string,
    type = "text/plain",
    origin: string | null = ORIGIN,
  ) =>
    send("/public/media/files", {
      method: "PUT",
      body,
      headers: {
        "content-type": type,
        "content-length": String(new TextEncoder().encode(body).length),
        ...headersOf(token, origin),
      },
    });

  const read = (
    token: string,
    key: string,
    headers: Record<string, string> = {},
    origin: string | null = ORIGIN,
  ) =>
    send(`/public/media/files/${key}`, {
      headers: { ...headers, ...headersOf(token, origin) },
    });

  // Uploads a body and returns its key; throws on a refusal.
  async function keyOf(token: string, body: string, type?: string) {
    const response = await upload(token, body, type);
    if (response.status !== 200) {
      throw new Error(`upload ${response.status}: ${await response.text()}`);
    }
    return ((await response.json()) as { key: string }).key;
  }

  async function add(
    token: string,
    name: string,
    body = name,
    parentId?: string,
  ) {
    const key = await keyOf(token, body);
    const answer = await call(token, "publicAddFile", { key, name, parentId });
    if (!answer.data) throw new Error(`add ${answer.status} ${answer.code}`);
    return answer.data["publicAddFile"] as { id: string; key: string };
  }

  async function folder(token: string, name: string, parentId?: string) {
    const answer = await call(token, "publicCreateFolder", { name, parentId });
    if (!answer.data) throw new Error(`folder ${answer.status} ${answer.code}`);
    return answer.data["publicCreateFolder"] as { id: string };
  }

  type Bound = Awaited<ReturnType<typeof client.app>>;
  async function token(app: Bound, extra: Record<string, unknown> = {}) {
    const result = await client.mint(app, extra);
    const minted = result.data?.["mintAccessToken"] as { token: string };
    if (!minted) throw new Error(JSON.stringify(result.errors));
    return minted.token;
  }

  return {
    ...world,
    ...client,
    send,
    post,
    call,
    upload,
    read,
    keyOf,
    add,
    folder,
    token,
  };
}
