import { describe, expect, test } from "bun:test";
import type { Limits } from "@/http/rate-limits";
import { rateLimited } from "@/i18n/fail";
import { publicWorld } from "../../../../test/public.harness";
import { switchableTokens } from "../../../../test/tokens.harness";

const tokens = switchableTokens();
const state = { limited: false };
const pass = async () => undefined;
const limits: Limits = {
  workspaceCreate: pass,
  invitationSend: pass,
  invitationCode: pass,
  clientRequest: pass,
  publicAddress: pass,
  publicToken: async () => {
    if (state.limited) throw rateLimited(30);
  },
};
const world = publicWorld({ limits, tokens: tokens.open });

async function reader() {
  return world.token(await world.app());
}

describe("admit and grantFor", () => {
  test("refuse a token past its rate limit, saying when to retry", async () => {
    const token = await reader();
    state.limited = true;
    const graphql = await world.call(token, "widgetSession");
    const media = await world.read(token, crypto.randomUUID());
    state.limited = false;
    for (const answer of [graphql, media]) {
      expect(answer.status).toBe(429);
      expect(answer.headers.get("retry-after")).toBe("30");
    }
  });

  test("refuse every request while Redis is down", async () => {
    const token = await reader();
    tokens.down = true;
    const graphql = await world.call(token, "widgetSession");
    const media = await world.read(token, crypto.randomUUID());
    tokens.down = false;
    expect([graphql.status, graphql.code]).toEqual([
      503,
      "tokens.errors.unavailable",
    ]);
    expect(media.status).toBe(503);
  });
});
