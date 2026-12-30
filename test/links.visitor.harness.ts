import { afterAll, beforeAll, beforeEach } from "bun:test";
import { startTestRedis, type TestRedis } from "@softistx/redis/testing";
import { startTestS3, type TestS3 } from "@softistx/s3/testing";
import { RedisClient, S3Client } from "bun";
import { createUploadLimit, openBucket } from "@/core/storage";
import { clientHeader } from "@/http/csrf";
import { createLinkGate, LINK_GRANT_HEADER } from "@/modules/links/public";
import { linksArea } from "./links.harness";
import { type Gql, world } from "./workspaces.harness";

export const SHARE_LINK =
  "query($token: String!) { shareLink(token: $token) { passwordRequired retryAfter node { id type name size mimeType key status } } }";
export const OPEN_LINK =
  "mutation($token: String!, $password: String) { openShareLink(token: $token, password: $password) { grant expiresAt } }";
export const LINK_NODES =
  "query($token: String!, $parentId: ID, $first: Int, $after: String) { linkNodes(token: $token, parentId: $parentId, first: $first, after: $after) { nodes { id type name key } pageInfo { endCursor hasNextPage } } }";

const ADD =
  "mutation($input: AddFileInput!) { addFile(input: $input) { id key } }";
const BUCKET = "storix-links-spec";

type World = Awaited<ReturnType<typeof world>>;
export type Area = Awaited<ReturnType<typeof linksArea>>;

export interface SharedFile {
  id: string;
  key: string;
  body: string;
}

// Share links through the real app, on a real SeaweedFS and Redis: what a
// member sets up and what a visitor, who has no account, asks.
export function visitorWorld(
  options: {
    scanner?: NonNullable<
      NonNullable<Parameters<typeof world>[0]>["media"]
    >["scanner"];
    scans?: NonNullable<Parameters<typeof world>[0]>["scans"];
  } = {},
) {
  let s3: TestS3;
  let redis: TestRedis;
  let client: RedisClient;
  const state = {} as {
    w: World;
    redis: TestRedis;
    client: RedisClient;
    store: S3Client;
  };

  beforeAll(async () => {
    s3 = await startTestS3();
    await s3.createBucket(BUCKET);
    state.store = new S3Client({
      bucket: BUCKET,
      accessKeyId: s3.accessKeyId,
      secretAccessKey: s3.secretAccessKey,
      endpoint: s3.endpoint,
      region: s3.region,
    });
    redis = await startTestRedis();
    client = new RedisClient(redis.uri);
    state.redis = redis;
    state.client = client;
    state.w = await world({
      ...(options.scans && { scans: options.scans }),
      media: {
        ...(options.scanner && { scanner: options.scanner }),
        bucket: openBucket({
          bucket: BUCKET,
          accessKeyId: s3.accessKeyId,
          secretAccessKey: s3.secretAccessKey,
          endpoint: s3.endpoint,
          region: s3.region,
        }),
        limit: createUploadLimit(client, {
          limit: 1000,
          per: 60_000,
          burst: 1000,
        }),
      },
      links: createLinkGate(client),
    });
  }, 300_000);
  afterAll(async () => {
    client?.close();
    await redis?.stop();
    await s3?.stop();
  });
  beforeEach(() => redis.reset());

  // A request with no account, and the grant when there is one.
  const ask = (
    query: string,
    variables: Record<string, unknown>,
    grant?: string,
  ): Promise<Gql & { data: Record<string, never> | null }> =>
    state.w.send(
      grant ? ({ headers: { [LINK_GRANT_HEADER]: grant } } as never) : null,
      query,
      { variables },
    ) as never;

  // The answer's status and body, byte for byte.
  async function raw(
    query: string,
    variables: Record<string, unknown>,
    grant?: string,
  ) {
    const response = await state.w.h.app.fetch(
      new Request("http://localhost/graphql", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [clientHeader]: "spec",
          ...(grant ? { [LINK_GRANT_HEADER]: grant } : {}),
        },
        body: JSON.stringify({ query, variables }),
      }),
    );
    return { status: response.status, body: await response.text() };
  }

  // Passes the link and answers its grant.
  async function open(token: string, password?: string): Promise<string> {
    const result = await ask(OPEN_LINK, { token, password });
    if (result.errors) throw new Error(JSON.stringify(result.errors));
    return (result.data as never as { openShareLink: { grant: string } })
      .openShareLink.grant;
  }

  const media = (path: string, grant?: string, init: RequestInit = {}) =>
    state.w.h.app.fetch(
      new Request(`http://localhost/link-media/files/${path}`, {
        ...init,
        headers: {
          ...(grant ? { [LINK_GRANT_HEADER]: grant } : {}),
          ...(init.headers as Record<string, string> | undefined),
        },
      }),
    );

  // A rendition of a file, stored where the worker would store it.
  const rendition = (area: Area, key: string, size: string, body: string) =>
    state.store.write(
      `workspaces/${area.workspace.id}/files/${key}/${size}`,
      body,
      { type: "image/webp" },
    );

  // A file of the owner's, uploaded and recorded under a folder.
  async function file(
    area: Area,
    parentId: string,
    name: string,
    body = "0123456789abcdefghij",
  ): Promise<SharedFile> {
    const put = await state.w.h.app.fetch(
      new Request("http://localhost/media/files", {
        method: "PUT",
        body,
        headers: {
          ...area.workspace.owner.headers,
          "x-storix-workspace": area.workspace.id,
          "content-type": "text/plain",
        },
      }),
    );
    const { key } = (await put.json()) as { key: string };
    const added = await area.owner.send(ADD, {
      input: { key, name, parentId },
    });
    if (added.errors) throw new Error(JSON.stringify(added.errors));
    const file = added.data?.["addFile"] as unknown;
    const { id } = file as { id: string };
    return { id, key, body };
  }

  return {
    state,
    ask,
    raw,
    open,
    media,
    file,
    rendition,
    area: () => linksArea(state.w),
  };
}
