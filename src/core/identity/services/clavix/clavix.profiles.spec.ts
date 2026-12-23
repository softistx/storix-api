import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ClavixTenantUser } from "@softistx/alxia-clavix/machine";
import { startTestRedis, type TestRedis } from "@softistx/redis/testing";
import { RedisClient } from "bun";
import {
  clavixProfiles,
  memoryProfileStore,
  PROFILE_TTL_SECONDS,
  redisProfileStore,
} from "./clavix.profiles";

const ada: ClavixTenantUser = {
  id: "s1",
  email: "ada@storix.test",
  name: "Ada",
  emailVerified: true,
  active: true,
  createdAt: new Date(),
  givenName: null,
  familyName: null,
  locale: null,
  picture: null,
};

function counted() {
  let time = 0;
  const asked: string[] = [];
  const profiles = clavixProfiles({
    machine: {
      user: async (by) => {
        if (!("id" in by)) return null;
        asked.push(by.id);
        return by.id === ada.id ? ada : null;
      },
    },
    store: memoryProfileStore(() => time),
  });
  return {
    profiles,
    asked,
    wait: (seconds: number) => {
      time += seconds * 1000;
    },
  };
}

describe("the provider's profiles", () => {
  test("a profile is kept for a short time, until forgotten", async () => {
    const { profiles, asked, wait } = counted();

    await profiles.user("s1");
    expect(await profiles.user("s1")).toEqual(ada);
    expect(asked).toHaveLength(1);
    wait(PROFILE_TTL_SECONDS);
    await profiles.user("s1");
    await profiles.forget("s1");
    await profiles.user("s1");

    expect(asked).toHaveLength(3);
  });

  test("a read that a forget overtook is not kept", async () => {
    const answers: ((user: ClavixTenantUser) => void)[] = [];
    const store = memoryProfileStore();
    const profiles = clavixProfiles({
      machine: {
        user: () => new Promise((resolve) => answers.push(resolve)),
      },
      store,
    });

    const read = profiles.user(ada.id);
    await Bun.sleep(0);
    await profiles.forget(ada.id);
    answers[0]?.(ada);

    expect(await read).toEqual(ada);
    expect(await store.get(ada.id)).toBeUndefined();
  });

  test("a read that failed leaves nothing: the next one is kept", async () => {
    let failing = true;
    const store = memoryProfileStore();
    const profiles = clavixProfiles({
      machine: {
        user: async () => {
          if (failing) throw new Error("the provider is away");
          return ada;
        },
      },
      store,
    });
    await expect(profiles.user(ada.id)).rejects.toThrow("the provider is away");
    failing = false;

    expect(await profiles.user(ada.id)).toEqual(ada);
    expect(await store.get(ada.id)).toEqual(ada);
  });

  test("a person the provider does not know is asked for again", async () => {
    const { profiles, asked } = counted();

    expect(await profiles.user("s2")).toBeNull();
    expect(await profiles.user("s2")).toBeNull();

    expect(asked).toHaveLength(2);
  });
});

describe("the profiles kept in Redis", () => {
  let server: TestRedis;
  let client: RedisClient;
  beforeAll(async () => {
    server = await startTestRedis();
    client = new RedisClient(server.uri);
  }, 300_000);
  afterAll(async () => {
    client?.close();
    await server?.stop();
  });

  test("a profile comes back as it was, until deleted", async () => {
    const store = redisProfileStore(client, { name: "spec:clavix-profile" });

    await store.set(ada.id, ada);
    expect(await store.get(ada.id)).toEqual(ada);
    await store.delete(ada.id);

    expect(await store.get(ada.id)).toBeUndefined();
  });
});
