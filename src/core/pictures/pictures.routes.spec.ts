import { beforeAll, describe, expect, test } from "bun:test";
import { IMAGE, picturesWorld, pictureUrlOf } from "~/pictures.harness";
import { pictureVersionOf } from "../identity";
import { specSubject } from "../identity/identity.harness";
import { mediaKinds } from "../storage/storage.kinds";

type World = Awaited<ReturnType<typeof picturesWorld>>;
type User = Awaited<ReturnType<World["h"]["account"]>>;

describe("GET /media/accounts/:accountId/picture", () => {
  let w: World;
  let me: User;
  let path: string;

  beforeAll(async () => {
    // No bucket: what the storage routes answer is their own 503.
    w = await picturesWorld({ media: { bucket: undefined } });
    me = await w.withPicture();
    path = `/media/accounts/${me.principal.accountId}/picture`;
  }, 300_000);

  test("streams the picture, cached for good under its version", async () => {
    const v = pictureVersionOf(
      pictureUrlOf(specSubject(me.principal.accountId)),
    );
    const res = await w.get(`${path}?v=${v}`, me.headers);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe(
      "private, max-age=31536000, immutable",
    );
    expect(await res.text()).toBe(IMAGE);
  });

  test("a refusal reads like a missing picture", async () => {
    const bare = await w.h.account();
    const missing = await w.picture(bare, bare.principal.accountId);
    const refused = await w.picture(bare, me.principal.accountId);
    const unknown = await w.picture(bare, "no-such-account");
    for (const res of [missing, refused, unknown]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });

  test("a provider that is down is a 503", async () => {
    w.provider.down = true;
    const res = await w.get(path, me.headers);
    w.provider.down = false;
    expect(res.status).toBe(503);
  });

  test("neither shadows /media nor is shadowed by it", async () => {
    const kinds = mediaKinds({
      available: false,
      limit: async () => undefined as never,
      fileReader: async () => undefined as never,
    });
    expect(Object.keys(kinds)).not.toContain("accounts");
    expect((await w.get(path, me.headers)).status).toBe(200);
    const workspace = await w.workspaceOf(me);
    const file = await w.get("/media/files/some-key", {
      ...me.headers,
      "x-storix-workspace": workspace.id,
    });
    // The storage routes' own refusal, not the picture route's.
    expect(file.status).toBe(404);
    expect(await file.json()).toMatchObject({
      errors: [{ extensions: { code: "storage.errors.not-found" } }],
    });
  });
});
