import { describe, expect, test } from "bun:test";
import { RedisClient } from "bun";
import { bindLinkLimits } from "./limits.utils";

describe("bindLinkLimits", () => {
  test("binds the five counters without connecting", () => {
    const client = new RedisClient("redis://127.0.0.1:1", {
      autoReconnect: false,
    });

    const bound = bindLinkLimits(client);

    expect(Object.keys(bound)).toEqual([
      "resolves",
      "uploads",
      "pairs",
      "totals",
      "locks",
    ]);
    client.close();
  });
});
