import { describe, expect, test } from "bun:test";
import type { MediaRequires } from "./storage.context";
import { LOGOS_MAX_BYTES } from "./storage.kinds";
import { authorizeLogoRead, authorizeLogoWrite } from "./storage.logos";
import { mediaWorld } from "./storage.media.harness";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const UPDATE =
  "mutation($key: String) { updateWorkspace(input: { logoKey: $key }) { logoKey } }";

const { state, call, put, codeOf } = mediaWorld();

const upload = (
  user = state.wsA.owner,
  workspace = state.wsA.id,
  body: BodyInit = PNG,
  type = "image/png",
) => put(user, workspace, body, type, "logos");

async function shown() {
  const res = await upload();
  const { key } = (await res.json()) as { key: string };
  await state.w.send(state.wsA.owner, UPDATE, {
    workspace: state.wsA.id,
    variables: { key },
  });
  return key;
}

describe("the logos kind", () => {
  test("any member of the owner reads, whatever workspace the request names", async () => {
    const key = await shown();
    const member = await state.w.join(state.wsA, "MEMBER");
    const own = await state.w.workspaceOf(member.user);
    for (const header of [state.wsA.id, own.id, undefined]) {
      const res = await call(member.user, header, `/media/logos/${key}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
    }
  });

  test("a non-member, an unknown key and an unset logo are 404; nobody is 401", async () => {
    const key = await shown();
    const outsider = await call(
      state.wsB.owner,
      state.wsB.id,
      `/media/logos/${key}`,
    );
    expect(outsider.status).toBe(404);
    expect(await codeOf(outsider)).toBe("storage.errors.not-found");
    const spare = (await (await upload()).json()) as { key: string };
    for (const none of [spare.key, crypto.randomUUID()]) {
      const res = await call(
        state.wsA.owner,
        state.wsA.id,
        `/media/logos/${none}`,
      );
      expect(res.status).toBe(404);
    }
    const anonymous = await call(null, state.wsA.id, `/media/logos/${key}`);
    expect(anonymous.status).toBe(401);
  });

  test("only who manages the named workspace uploads", async () => {
    const member = await state.w.join(state.wsA, "MEMBER");
    const admin = await state.w.join(state.wsA, "ADMIN");
    expect((await upload(admin.user)).status).toBe(200);
    expect((await upload(member.user)).status).toBe(403);
    expect((await upload(state.wsB.owner)).status).toBe(404);
  });

  test("takes three picture types up to 1 MiB, throttled", async () => {
    const text = await upload(undefined, undefined, "hello", "text/plain");
    expect(text.status).toBe(415);
    const big = new Uint8Array(LOGOS_MAX_BYTES + 1);
    big.set(PNG);
    expect((await upload(undefined, undefined, big)).status).toBe(413);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await upload()).status);
    expect(statuses).toContain(429);
  });

  test("no client app reaches a logo", async () => {
    const ctx = { client: {} } as unknown as MediaRequires;
    expect(await authorizeLogoRead(ctx, crypto.randomUUID())).toEqual({
      code: "not_found",
      status: 404,
    });
    expect(await authorizeLogoWrite(ctx)).toEqual({
      code: "forbidden",
      status: 403,
    });
  });
});
