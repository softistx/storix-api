import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { RedisClient } from "bun";
import { clavixReplayStore } from "@/config/clavix";
import { API } from "@/config/clavix.harness";
import { fakeClavix } from "../identity.clavix.harness";

// What a request answers over /graphql and /media: a guest only without a
// credential, 401 for a refused one, 503 when it cannot be judged.
type Clavix = Awaited<ReturnType<typeof fakeClavix>>;
type App = Awaited<ReturnType<Clavix["app"]>>;
type Headers = Record<string, string>;

const UNAUTHENTICATED = "auth.errors.unauthenticated";
const UNAVAILABLE = "identity.errors.unavailable";

async function graphql(app: App, headers: Headers) {
  const result = await app.client.query("{ viewer { email } }", { headers });
  return {
    status: result.response.status,
    code: result.errors?.[0]?.extensions?.code,
    data: result.data,
  };
}

async function media(app: App, headers: Headers) {
  const request = new Request(`${API}/media/files`, {
    method: "PUT",
    headers: {
      ...headers,
      "content-type": "text/plain",
      "x-storix-workspace": "0".repeat(24),
    },
    body: "hi",
  });
  return (await app.served.fetch(request)).status;
}

// A fresh person's proven headers for each URL: a proof is used once.
async function proven(clavix: Clavix, claims: Record<string, unknown> = {}) {
  const subject = crypto.randomUUID();
  clavix.person(subject, { email: `p-${subject}@storix.test` });
  const all = { sub: subject, ...claims };
  return {
    graphql: await clavix.signedIn(`${API}/graphql`, "POST", all),
    media: await clavix.signedIn(`${API}/media/files`, "PUT", all),
  };
}

let clavix: Clavix;
let app: App;
beforeAll(async () => {
  clavix = await fakeClavix();
  app = await clavix.app();
});
afterAll(() => clavix.stop());

describe("a credential that is presented", () => {
  test("none at all is a guest", async () => {
    expect(await graphql(app, {})).toMatchObject({
      status: 200,
      data: { viewer: null },
    });
  });

  test.each([
    ["expired", { exp: 1_000_000 }],
    ["for another audience", { aud: "https://other.storix.test/" }],
    ["from another issuer", { iss: "https://other.storix.test" }],
    ["not bound to a key", { cnf: undefined }],
    ["without the scope", { scope: "other:api" }],
  ])("%s is 401", async (_, claims) => {
    const headers = await proven(clavix, claims);
    expect(await graphql(app, headers.graphql)).toMatchObject({
      status: 401,
      code: UNAUTHENTICATED,
    });
    expect(await media(app, headers.media)).toBe(401);
  });

  test.each([
    ["not a token", { authorization: "Bearer not-a-token" }],
    ["an unknown scheme", { authorization: "Basic YTpi" }],
    ["an empty header", { authorization: "DPoP " }],
  ])("%s is 401", async (_, headers: Headers) => {
    expect(await graphql(app, headers)).toMatchObject({
      status: 401,
      code: UNAUTHENTICATED,
    });
    expect(await media(app, headers)).toBe(401);
  });

  test("without its proof, or with a proof used twice, is 401", async () => {
    const headers = await proven(clavix);
    const { authorization = "" } = headers.graphql;
    expect((await graphql(app, { authorization })).status).toBe(401);
    expect((await graphql(app, headers.graphql)).status).toBe(200);
    expect((await graphql(app, headers.graphql)).status).toBe(401);
  });
});

describe("a dependency that is down is 503, never a guest", () => {
  test("the provider's users API", async () => {
    const headers = await proven(clavix);
    clavix.usersApi.down = true;
    try {
      expect(await graphql(app, headers.graphql)).toMatchObject({
        status: 503,
        code: UNAVAILABLE,
      });
      expect(await media(app, headers.media)).toBe(503);
    } finally {
      clavix.usersApi.down = false;
    }
  });

  test("the provider's key set", async () => {
    const gone = await fakeClavix();
    const served = await gone.app();
    const headers = await proven(gone);
    gone.stop();
    expect((await graphql(served, headers.graphql)).status).toBe(503);
    expect(await media(served, headers.media)).toBe(503);
  });

  test("the replay store", async () => {
    const redis = new RedisClient("redis://127.0.0.1:1", {
      connectionTimeout: 200,
      maxRetries: 0,
    });
    const down = await fakeClavix(clavixReplayStore(redis));
    const served = await down.app();
    const headers = await proven(down);
    expect((await graphql(served, headers.graphql)).status).toBe(503);
    expect(await media(served, headers.media)).toBe(503);
    down.stop();
    redis.close();
  });
});
