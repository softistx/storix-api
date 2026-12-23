import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { startTestRedis, type TestRedis } from "@softistx/redis/testing";
import { RedisClient } from "bun";
import {
  LINK_ATTEMPTS,
  LINK_LOCK_MS,
  PAIR_ATTEMPTS,
  RESOLVES_PER_MINUTE,
} from "../rules";
import { createLinkGate, type LinkGate } from "./gate.service";

let redis: TestRedis;
let client: RedisClient;
let gate: LinkGate;

beforeAll(async () => {
  redis = await startTestRedis();
  client = new RedisClient(redis.uri);
  gate = createLinkGate(client);
}, 300_000);
afterAll(async () => {
  client?.close();
  await redis?.stop();
});
beforeEach(() => redis.reset());

const tries = async (linkId: string, ip: string, count: number) => {
  const results = [];
  for (let i = 0; i < count; i++) results.push(await gate.attempt(linkId, ip));
  return results;
};

describe("the limits of a share link", () => {
  test("lets an address resolve 60 links a minute", async () => {
    for (let i = 0; i < RESOLVES_PER_MINUTE; i++) {
      expect(await gate.resolve("10.0.0.1")).toBe(0);
    }

    expect(await gate.resolve("10.0.0.1")).toBeGreaterThan(0);
    expect(await gate.resolve("10.0.0.2")).toBe(0);
  });

  test("counts 5 password attempts per address and link", async () => {
    await tries("link-a", "10.0.0.1", PAIR_ATTEMPTS);

    const sixth = await gate.attempt("link-a", "10.0.0.1");

    expect(sixth).toMatchObject({ allowed: false });
    expect((await gate.attempt("link-a", "10.0.0.2")).allowed).toBe(true);
    expect((await gate.attempt("link-b", "10.0.0.1")).allowed).toBe(true);
    expect(await gate.lockedFor("link-a", "10.0.0.1")).toBeGreaterThan(0);
  });

  test("gives back an attempt whose password was right", async () => {
    for (let i = 0; i < 3 * PAIR_ATTEMPTS; i++) {
      const attempt = await gate.attempt("link-a", "10.0.0.1");
      if (!attempt.allowed) throw new Error("locked");
      await attempt.forgive();
    }
  });

  test("locks the link for 15 minutes past 50 attempts an hour", async () => {
    for (let i = 0; i < LINK_ATTEMPTS; i++) {
      const attempt = await gate.attempt("link-a", `10.0.1.${i}`);
      expect(attempt.allowed).toBe(true);
    }

    const next = await gate.attempt("link-a", "10.0.2.1");

    expect(next).toEqual({ allowed: false, retryAfter: LINK_LOCK_MS / 1000 });
    expect(await gate.lockedFor("link-a", "10.0.3.1")).toBeGreaterThan(890);
    expect((await gate.attempt("link-b", "10.0.2.1")).allowed).toBe(true);
  });

  test("allows nothing without Redis, or when it does not answer", async () => {
    const closed = { extensions: { code: "links.errors.unavailable" } };
    const none = createLinkGate(undefined);

    await expect(none.resolve("10.0.0.1")).rejects.toMatchObject(closed);
    await expect(none.attempt("l", "10.0.0.1")).rejects.toMatchObject(closed);
    await expect(none.grant("h")).rejects.toMatchObject(closed);

    const dead = new RedisClient("redis://127.0.0.1:1", {
      autoReconnect: false,
      connectionTimeout: 500,
      enableOfflineQueue: false,
    });
    const down = createLinkGate(dead);
    await expect(down.resolve("10.0.0.1")).rejects.toMatchObject(closed);
    await expect(down.grant("h")).rejects.toMatchObject(closed);
    dead.close();
  }, 30_000);
});
