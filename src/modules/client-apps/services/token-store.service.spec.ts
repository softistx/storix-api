import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from "bun:test";
import { startTestRedis, type TestRedis } from "@softistx/redis/testing";
import { RedisClient } from "bun";
import type { TokenRecord } from "../tokens.rules";
import { createTokenStore } from "./token-store.service";

const ctx = {} as { redis: TestRedis; client: RedisClient };
beforeAll(async () => {
  ctx.redis = await startTestRedis();
  ctx.client = new RedisClient(ctx.redis.uri);
});
afterAll(async () => {
  ctx.client?.close();
  await ctx.redis?.stop();
});
beforeEach(() => ctx.redis.reset());

const record = (extra: Partial<TokenRecord> = {}): TokenRecord => ({
  workspaceId: "w1",
  bindingId: "b1",
  folderId: "f1",
  mode: "READ",
  subject: "visitor",
  origin: "https://a.example",
  accept: [],
  maxBytes: null,
  maxFiles: null,
  epoch: 0,
  expiresAt: Date.now() + 60_000,
  ...extra,
});

const keys = async () =>
  (await ctx.client.send("KEYS", ["*storix.tokens*"])) as string[];
const members = async () => {
  for (const key of await keys()) {
    if ((await ctx.client.send("TYPE", [key])) === "zset") {
      return Number(await ctx.client.send("ZCARD", [key]));
    }
  }
  return 0;
};

describe("the token store", () => {
  test("keeps a record until its ttl, and drops it", async () => {
    const store = createTokenStore(ctx.client);
    await store.save("h1", record(), 60_000);
    expect(await store.find("h1")).toMatchObject({ bindingId: "b1" });
    const [key] = (await ctx.client.send("KEYS", [
      "*storix.token:*",
    ])) as string[];
    const left = Number(await ctx.client.send("PTTL", [key ?? ""]));
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(60_000);
    await store.drop("h1", "b1");
    expect(await store.find("h1")).toBeNull();
    expect(await members()).toBe(0);
  });

  test("the set of an app never outlives its latest token", async () => {
    const store = createTokenStore(ctx.client);
    await store.save("h1", record(), 60_000);
    await store.save("h2", record(), 120_000);
    for (const key of await keys()) {
      const left = Number(await ctx.client.send("PTTL", [key]));
      expect(left).toBeGreaterThan(60_000);
      expect(left).toBeLessThanOrEqual(125_000);
    }
  });

  test("lapsed entries leave the set at the next mint", async () => {
    const store = createTokenStore(ctx.client);
    await store.save("short", record(), 100);
    await store.save("long", record(), 60_000);
    expect(await members()).toBe(2);
    await Bun.sleep(5300);
    await store.save("next", record(), 60_000);
    expect(await members()).toBe(2);
  });

  test("ends every token of one app, or those of the named origins", async () => {
    const store = createTokenStore(ctx.client);
    await store.save("a", record(), 60_000);
    await store.save("b", record({ origin: "https://b.example" }), 60_000);
    await store.save("c", record({ bindingId: "b2" }), 60_000);
    await store.dropAll("b1", ["https://b.example"]);
    expect(await store.find("a")).not.toBeNull();
    expect(await store.find("b")).toBeNull();
    await store.dropAll("b1");
    expect(await store.find("a")).toBeNull();
    expect(await store.find("c")).not.toBeNull();
  });

  test("refuses every call without Redis, or when it does not answer", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    const down = new RedisClient("redis://127.0.0.1:1", {
      connectionTimeout: 100,
      autoReconnect: false,
    });
    for (const client of [undefined, down]) {
      const store = createTokenStore(client);
      for (const call of [
        () => store.save("h", record(), 1000),
        () => store.find("h"),
        () => store.drop("h", "b1"),
        () => store.dropAll("b1"),
      ]) {
        await expect(call()).rejects.toMatchObject({
          extensions: {
            code: "tokens.errors.unavailable",
            http: { status: 503 },
          },
        });
      }
    }
    down.close();
    log.mockRestore();
  });
});
