import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateVapidKeys } from "@softistx/push";
import { serverPush } from "./push";

const dir = await mkdtemp(join(tmpdir(), "storix-push-"));

afterAll(() => rm(dir, { recursive: true, force: true }));

describe("serverPush", () => {
  test("no path, a missing file or /dev/null is no Web Push", async () => {
    expect(await serverPush(undefined)).toBeUndefined();
    expect(await serverPush(join(dir, "absent"))).toBeUndefined();
    expect(await serverPush("/dev/null")).toBeUndefined();
  });

  test("a malformed file stops the start-up", async () => {
    const path = join(dir, "broken.json");
    await writeFile(path, "not json", { mode: 0o600 });
    await expect(serverPush(path)).rejects.toThrow("not valid JSON");
  });

  test("a key pair signs, and only the browsers' push services pass", async () => {
    const path = join(dir, "vapid.json");
    const pair = await generateVapidKeys();
    await writeFile(
      path,
      JSON.stringify({
        format: 1,
        subject: "mailto:ops@example.test",
        keys: [{ kid: "k1", createdAt: "2026-01-01T00:00:00Z", ...pair }],
      }),
      { mode: 0o600 },
    );

    const push = await serverPush(path);

    expect(push?.push?.keys?.current.publicKey).toBe(pair.publicKey);
    expect(
      await push?.checkEndpoint?.("https://fcm.googleapis.com/x"),
    ).toMatchObject({ ok: true });
    expect(
      await push?.checkEndpoint?.("https://elsewhere.example.com/x"),
    ).toMatchObject({ ok: false });
  });
});
