import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { memoryDpopReplayStore } from "@softistx/alxia-clavix";
import { RedisClient } from "bun";
import { clavixReplayStore, environmentClavixResource } from "./clavix";
import { API, call, guardedApp, localIssuer } from "./clavix.harness";
import { clavix } from "./env";

let provider: Awaited<ReturnType<typeof localIssuer>>;
let app: ReturnType<typeof guardedApp>;

beforeAll(async () => {
  provider = await localIssuer();
  app = guardedApp(provider.issuer, memoryDpopReplayStore());
});
afterAll(() => provider.stop());

// A request with the token and a fresh proof of it.
async function proven(claims?: Record<string, unknown>) {
  const token = await provider.token(claims);
  return call(`DPoP ${token}`, await provider.proof(token));
}

const answer = async (request: Request, on = app) => {
  const response = await on.fetch(request);
  return { status: response.status, body: await response.json() };
};

describe("the identity provider's resource", () => {
  test("accepts a good token with its proof", async () => {
    expect(await answer(await proven())).toEqual({
      status: 200,
      body: { viewer: { subject: "person-1" } },
    });
  });

  test("leaves a request without a token anonymous", async () => {
    expect(await answer(call())).toEqual({
      status: 200,
      body: { viewer: null },
    });
  });

  test.each([
    ["issuer", { iss: "https://other.storix.test" }, 401],
    ["audience", { aud: "https://other.storix.test/" }, 401],
    ["expired", { exp: 1_000_000 }, 401],
    ["scope", { scope: "other:api" }, 403],
  ])("refuses a wrong %s", async (_, claims, status) => {
    expect((await answer(await proven(claims))).status).toBe(status);
  });

  test("refuses a bound token without its proof", async () => {
    const token = await provider.token();
    expect((await answer(call(`DPoP ${token}`))).status).toBe(401);
  });

  test("refuses a proof used twice", async () => {
    const token = await provider.token();
    const proof = await provider.proof(token);
    expect((await answer(call(`DPoP ${token}`, proof))).status).toBe(200);
    expect((await answer(call(`DPoP ${token}`, proof))).body).toMatchObject({
      reason: "dpop_proof_replay",
    });
  });

  test("refuses a proof made for another URL", async () => {
    const token = await provider.token();
    const proof = await provider.proof(token, `${API}/other`);
    expect((await answer(call(`DPoP ${token}`, proof))).status).toBe(401);
  });

  test("refuses the Bearer scheme, for a bound and an unbound token", async () => {
    const bound = await provider.token();
    expect((await answer(call(`Bearer ${bound}`))).status).toBe(401);
    const unbound = await provider.token({ cnf: undefined });
    expect((await answer(call(`Bearer ${unbound}`))).status).toBe(401);
  });

  test("answers 503 when the key set cannot be read", async () => {
    const gone = await localIssuer();
    const token = await gone.token();
    const request = call(`DPoP ${token}`, await gone.proof(token));
    const guarded = guardedApp(gone.issuer, memoryDpopReplayStore());
    gone.stop();
    expect((await answer(request, guarded)).status).toBe(503);
  });

  test("answers 503 when the replay store is down", async () => {
    const down = new RedisClient("redis://127.0.0.1:1", {
      connectionTimeout: 200,
      maxRetries: 0,
    });
    const errors: unknown[] = [];
    const guarded = guardedApp(
      provider.issuer,
      clavixReplayStore(down),
      (error) => errors.push(error),
    );
    expect((await answer(await proven(), guarded)).status).toBe(503);
    expect(errors).toHaveLength(1);
    down.close();
  });

  test("is absent while the environment has no settings", () => {
    const resource = environmentClavixResource(() => null);
    expect(resource === undefined).toBe(clavix === undefined);
  });
});
