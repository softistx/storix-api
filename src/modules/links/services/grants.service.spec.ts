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
  createLinkGrants,
  type GrantRecord,
  type LinkGrants,
} from "./grants.service";

let redis: TestRedis;
let client: RedisClient;
let grants: LinkGrants;

beforeAll(async () => {
  redis = await startTestRedis();
  client = new RedisClient(redis.uri);
  grants = createLinkGrants(client);
}, 300_000);
afterAll(async () => {
  client?.close();
  await redis?.stop();
});
beforeEach(() => redis.reset());

const record: GrantRecord = {
  workspaceId: "w",
  linkId: "l",
  tokenHash: "t",
  stamp: "s",
  until: 1,
};

describe("the grants of share links", () => {
  test("keeps a grant under its hash for as long as asked", async () => {
    await grants.saveGrant("hash", record, 200);

    expect(await grants.grant("hash")).toEqual(record);
    expect(await grants.grant("other")).toBeNull();
    await Bun.sleep(400);
    expect(await grants.grant("hash")).toBeNull();
  });

  test("counts a mark once, under concurrent calls", async () => {
    let count = 0;
    const counting = async () => {
      count++;
      return true;
    };

    const results = await Promise.all(
      Array.from({ length: 5 }, () => grants.countOnce("mark", counting)),
    );

    expect(results).toEqual([true, true, true, true, true]);
    expect(count).toBe(1);
    expect(await grants.counted("mark")).toBe(true);
  });

  test("does not mark what was refused", async () => {
    expect(await grants.countOnce("mark", async () => false)).toBe(false);
    expect(await grants.counted("mark")).toBe(false);
  });
});
