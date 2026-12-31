import { expect } from "bun:test";
import type { world } from "../../../test/workspaces.harness";
import type { openBucket } from "./index";

type World = Awaited<ReturnType<typeof world>>;
type Workspace = Awaited<ReturnType<World["workspaceOf"]>>;
type User = Awaited<ReturnType<World["h"]["account"]>>;

export interface MediaState {
  w: World;
  wsA: Workspace;
  wsB: Workspace;
  bucket: ReturnType<typeof openBucket>;
}

export const text = "0123456789abcdefghij";

// Uploads, then records the object as a file in the caller's root: `files`
// reads only serve a key a live node of the caller's own tree holds.
async function recordFile(
  state: MediaState,
  upload: () => Response | Promise<Response>,
  user: User,
  workspace: string,
) {
  const res = await upload();
  expect(res.status).toBe(200);
  const up = (await res.json()) as {
    key: string;
    contentType: string;
    size: number;
  };
  const roots = await state.w.send(user, "{ roots { id } }", { workspace });
  const parentId = ((roots.data?.["roots"] ?? []) as { id: string }[])[0]?.id;
  const added = await state.w.send(
    user,
    "mutation($input: AddFileInput!) { addFile(input: $input) { id } }",
    {
      workspace,
      variables: {
        input: { key: up.key, name: `f-${up.key}.txt`, parentId },
      },
    },
  );
  expect(added.errors).toBeUndefined();
  return up;
}

// The calls a media spec makes, on the world `mediaWorld` starts.
export function mediaRequests(state: MediaState) {
  const call = (
    user: User | null,
    workspace: string | undefined,
    path: string,
    init: RequestInit = {},
  ) =>
    state.w.h.app.fetch(
      new Request(`http://localhost${path}`, {
        ...init,
        headers: {
          ...(user?.headers ?? {}),
          ...(workspace ? { "x-storix-workspace": workspace } : {}),
          ...(init.headers as Record<string, string> | undefined),
        },
      }),
    );
  const put = (
    user: User | null,
    workspace: string | undefined,
    body: BodyInit,
    type = "application/octet-stream",
    kind = "files",
  ) =>
    call(user, workspace, `/media/${kind}`, {
      method: "PUT",
      body,
      headers: { "content-type": type },
    });
  const codeOf = async (res: Response) =>
    ((await res.json()) as { errors: { extensions: { code: string } }[] })
      .errors[0]?.extensions.code;

  async function fetchObject(key: string) {
    const bucket = state.bucket as unknown as {
      exists(p: { key: string }): Promise<boolean>;
    };
    return (await bucket.exists({ key })) ? 200 : 404;
  }

  const stored = (
    user: User,
    workspace: string,
    body: string = text,
    type = "text/plain",
  ) =>
    recordFile(state, () => put(user, workspace, body, type), user, workspace);

  return { call, put, codeOf, stored, fetchObject };
}
