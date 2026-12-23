import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { API } from "@/config/clavix.harness";
import { fakeClavix } from "../identity.clavix.harness";

let clavix: Awaited<ReturnType<typeof fakeClavix>>;
beforeAll(async () => {
  clavix = await fakeClavix();
});
afterAll(() => clavix.stop());

// A verified, active user of the provider, with a subject of their own.
function person(email = `p-${crypto.randomUUID()}@storix.test`) {
  const subject = crypto.randomUUID();
  clavix.person(subject, { email });
  return { subject, email, claims: { sub: subject } };
}

const signIn = async (claims: Record<string, unknown>) =>
  clavix.identity.authenticate(await clavix.request(claims));

describe("the principal of a request", () => {
  test("a bound token is the person's account, made at the first request", async () => {
    const ada = person();

    const principal = await signIn({ ...ada.claims, amr: ["otp"] });

    expect(principal).toMatchObject({
      email: ada.email,
      name: "Ada",
      emailVerified: true,
    });
    expect(await clavix.identity.accounts.byEmail(ada.email)).toMatchObject({
      accountId: principal?.accountId,
    });
    expect(
      await clavix.identity.accounts.byIds([principal?.accountId ?? ""]),
    ).toHaveLength(1);
  });

  test("a request is read once, and its body is left to the next reader", async () => {
    const ada = person();
    const headers = await clavix.signedIn(`${API}/graphql`, "POST", ada.claims);
    const request = new Request(`${API}/graphql`, {
      method: "POST",
      headers,
      body: "{}",
    });

    const first = await clavix.identity.authenticate(request);

    expect(await clavix.identity.authenticate(request)).toEqual(first);
    expect(first).not.toBeNull();
    expect(await request.text()).toBe("{}");
  });

  test("only a request without a credential is a guest", async () => {
    expect(
      await clavix.identity.authenticate(new Request(`${API}/graphql`)),
    ).toBeNull();
  });

  test("refused: an unbound token, a machine token, an unknown person", async () => {
    const ada = person();
    const unbound = await clavix.issuer.token({
      ...ada.claims,
      cnf: undefined,
    });
    const bare = new Request(`${API}/graphql`, {
      headers: { authorization: `Bearer ${unbound}` },
    });
    const refused = expect.objectContaining({
      extensions: expect.objectContaining({
        code: "auth.errors.unauthenticated",
      }),
    });

    await expect(clavix.identity.authenticate(bare)).rejects.toEqual(refused);
    await expect(signIn({ sub: "web", client_id: "web" })).rejects.toEqual(
      refused,
    );
    await expect(signIn({ sub: "nobody-knows" })).rejects.toEqual(refused);
  });

  test("a machine token with the integration scope is a client, never a person", async () => {
    const machine = {
      sub: "shop",
      client_id: "shop",
      scope: "storix:integration",
    };
    const request = await clavix.request(machine);

    expect(await clavix.identity.client(request)).toEqual({
      kind: "client",
      clientId: "shop",
    });
    await expect(clavix.identity.authenticate(request)).rejects.toBeDefined();
  });

  test("the integration scope alone signs no person in", async () => {
    const ada = person();
    const claims = { ...ada.claims, scope: "storix:integration" };

    await expect(signIn(claims)).rejects.toMatchObject({
      extensions: { code: "identity.errors.scope-missing" },
    });
    const both = { ...ada.claims, scope: "storix:api storix:integration" };
    const request = await clavix.request(both);
    expect(await clavix.identity.client(request)).toBeNull();
    expect(await clavix.identity.authenticate(request)).toMatchObject({
      email: ada.email,
    });
  });

  test("an account deactivated here is refused although its link stands", async () => {
    const ada = person();
    const principal = await signIn(ada.claims);

    await clavix.accounts.user.setActive(
      { id: principal?.accountId ?? "" },
      false,
    );

    await expect(signIn(ada.claims)).rejects.toThrow();
  });

  test("fresh at 9 minutes, stale at 11 and with no auth_time", async () => {
    const ada = person();
    const freshness = async (claims: Record<string, unknown>) => {
      const principal = await signIn({ ...ada.claims, ...claims });
      if (!principal) throw new Error("nobody");
      return () => clavix.identity.assertFresh(principal);
    };

    expect(await freshness(clavix.signedInAgo(9))).not.toThrow();
    for (const stale of [clavix.signedInAgo(11), {}]) {
      expect(await freshness(stale)).toThrow(
        expect.objectContaining({
          extensions: expect.objectContaining({
            code: "auth.errors.step-up-required",
          }),
        }),
      );
    }
  });
});

describe("the app over the provider", () => {
  let app: Awaited<ReturnType<(typeof clavix)["app"]>>;
  beforeAll(async () => {
    app = await clavix.app();
  });

  const viewer = async (claims: Record<string, unknown>) =>
    app.client.query("{ viewer { email } }", {
      // The URL the client calls is the one the proof names.
      headers: await clavix.signedIn(`${API}/graphql`, "POST", claims),
    });
  // An upload: the viewer is checked before the body or the bucket.
  const media = async (claims: Record<string, unknown>) => {
    const url = `${API}/media/files`;
    const headers = {
      ...(await clavix.signedIn(url, "PUT", claims)),
      "content-type": "text/plain",
      "x-storix-workspace": "0".repeat(24),
    };
    const request = new Request(url, { method: "PUT", headers, body: "hi" });
    return (await app.served.fetch(request)).status;
  };

  test("a person reaches /graphql; a machine token is 401 there and on /media", async () => {
    const ada = person();

    expect((await viewer(ada.claims)).data).toEqual({
      viewer: { email: ada.email },
    });
    const machine = { sub: "web", client_id: "web" };
    expect((await viewer(machine)).response.status).toBe(401);
    expect(await media(machine)).toBe(401);
  });

  test("a user disabled at the provider gets 401 once the webhook says so", async () => {
    const ada = person();
    expect((await viewer(ada.claims)).data).toEqual({
      viewer: { email: ada.email },
    });
    clavix.person(ada.subject, { email: ada.email, active: false });
    // The cached profile still says active.
    expect((await viewer(ada.claims)).data).toEqual({
      viewer: { email: ada.email },
    });

    const delivered = await app.served.fetch(
      clavix.delivery("user.disabled", ada.subject),
    );

    expect(delivered.status).toBe(200);
    const after = await viewer(ada.claims);
    expect(after.response.status).toBe(401);
    expect(after.errors?.[0]?.extensions?.code).toBe(
      "auth.errors.unauthenticated",
    );
    expect(await media(ada.claims)).toBe(401);
  });
});
