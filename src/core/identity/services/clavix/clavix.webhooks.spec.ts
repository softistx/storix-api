import { describe, expect, test } from "bun:test";
import { memoryDedupeStore } from "@softistx/alxia-clavix/webhooks";
import { mintWebhookSecret } from "@softistx/janus-webhooks";
import { fakeClavix } from "../../identity.clavix.harness";
import { clavixProfileWebhooks } from "./clavix.webhooks";

const types = [
  "user.deleted",
  "user.disabled",
  "user.enabled",
  "user.profileUpdated",
  "user.avatarChanged",
  "user.avatarRemoved",
];

describe("the provider's webhooks", () => {
  test("every user event drops the cached profile, and only that", async () => {
    const h = await fakeClavix();
    h.person("s1", { email: "ada@storix.test" });
    for (const type of types) {
      await h.profiles.user("s1");
      const before = h.asked.length;

      expect(await h.webhooks.receive(h.delivery(type, "s1"))).toBe(200);
      await h.profiles.user("s1");

      expect(h.asked.length).toBe(before + 1);
    }
    await h.stop();
  });

  test("a redelivery is answered 200 and does nothing", async () => {
    const h = await fakeClavix();
    const forgotten: string[] = [];
    const secret = mintWebhookSecret();
    const webhooks = clavixProfileWebhooks({
      secret,
      dedupe: memoryDedupeStore(),
      forget: async (subject) => {
        forgotten.push(subject);
      },
      onLog: () => undefined,
    });
    const once = () =>
      h.delivery("user.disabled", "s1", { id: "evt-1", signedWith: secret });

    expect(await webhooks.receive(once())).toBe(200);
    expect(await webhooks.receive(once())).toBe(200);

    expect(forgotten).toEqual(["s1"]);
    await h.stop();
  });

  test("a bad or an old signature is refused before the body counts, and nothing is logged of it", async () => {
    const h = await fakeClavix();
    h.person("s1", { email: "ada@storix.test" });
    await h.profiles.user("s1");
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);

    for (const bad of [
      h.delivery("user.disabled", "s1", { signedWith: mintWebhookSecret() }),
      h.delivery("user.disabled", "s1", { at: hourAgo }),
    ]) {
      expect(await h.webhooks.receive(bad)).toBe(401);
    }

    await h.profiles.user("s1");
    expect(h.asked).toEqual(["s1"]);
    expect(h.logs.join("\n")).not.toContain("s1");
    await h.stop();
  });
});
