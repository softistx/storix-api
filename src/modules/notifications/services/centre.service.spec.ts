import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeliverJob } from "@softistx/notify";
import { generateVapidKeys } from "@softistx/push";
import { connection } from "@/config/db";
import { env } from "@/config/env";
import { serverPush } from "@/config/push";
import { noticeFixture, storedNotices } from "../../../../test/notices.harness";
import { recipientOf } from "../utils";
import { createNoticeCentre } from "./centre.service";

const dir = await mkdtemp(join(tmpdir(), "storix-centre-"));
afterAll(() => rm(dir, { recursive: true, force: true }));

const share = {
  type: "share" as const,
  ref: "node-1",
  data: { workspaceId: "w1", nodeId: "node-1", node: "Plan", role: "VIEWER" },
};
const account = () => crypto.randomUUID();

describe("createNoticeCentre", () => {
  test("without a dispatcher a notice is stored and mailed at once, in the recipient's language", async () => {
    const id = account();
    const f = noticeFixture({ locales: { [id]: "fr" } });
    await f.centre.notify(recipientOf(id), share);
    expect(await storedNotices(id)).toHaveLength(1);
    expect(f.sent).toEqual([
      {
        to: `${id}@storix.test`,
        subject: "fr:notifications.mail.shared.subject",
      },
    ]);
  });

  test("a mailer that fails is logged and the notice stands", async () => {
    const id = account();
    const f = noticeFixture();
    f.failing.on = true;
    await f.centre.notify(recipientOf(id), share);
    expect(await storedNotices(id)).toHaveLength(1);
    expect(f.logs.join()).toContain("not delivered");
  });

  test("with a dispatcher the delivery is queued, not sent", async () => {
    const jobs: DeliverJob[] = [];
    const f = noticeFixture({
      dispatcher: {
        enqueue: async (job) => {
          jobs.push(job);
        },
      },
    });
    const id = account();
    await f.centre.notify(recipientOf(id), share);
    expect(jobs).toHaveLength(1);
    expect(f.sent).toEqual([]);
  });

  test("the mail channel turned off keeps the notice and sends nothing", async () => {
    const id = account();
    const f = noticeFixture();
    await f.centre.preferences.update(recipientOf(id), {
      value: { share: { mail: false } },
    });
    await f.centre.notify(recipientOf(id), share);
    expect(await storedNotices(id)).toHaveLength(1);
    expect(f.sent).toEqual([]);
  });

  test("with a key pair a browser's push service subscribes, another host does not", async () => {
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
    const f = noticeFixture();
    const centre = createNoticeCentre({
      db: connection.client.db(env.MONGO_CORE_DATABASE),
      accounts: f.accounts,
      text: (language, key) => `${language}:${key}`,
      mailer: { send: async () => {} } as never,
      from: "no-reply@storix.test",
      baseUrl: "https://app.storix.test",
      ...(push && { push }),
    });
    const id = account();
    const browser = (await generateVapidKeys()).publicKey;
    const auth = Buffer.alloc(16, 1).toString("base64url");
    const subscription = (endpoint: string) => ({
      endpoint,
      keys: { p256dh: browser, auth },
      expirationTime: null,
    });
    const endpoint = "https://fcm.googleapis.com/fcm/send/abc";

    expect(
      await centre.subscribePush(recipientOf(id), subscription(endpoint)),
    ).toMatchObject({ endpoint });
    await expect(
      centre.subscribePush(
        recipientOf(id),
        subscription("https://elsewhere.example.com/x"),
      ),
    ).rejects.toMatchObject({ code: "invalid-subscription" });
    expect(await centre.unsubscribePush(recipientOf(id), endpoint)).toBe(true);
    expect(await centre.unsubscribePush(recipientOf(id), endpoint)).toBe(false);
  });
});
