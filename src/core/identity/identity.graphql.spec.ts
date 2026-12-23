import { describe, expect, test } from "bun:test";
import { harness } from "./identity.harness";

const VIEWER =
  "{ viewer { id email name emailVerified locale hasSecondFactor sessionConfirmedUntil } }";

describe("the identity operations over /graphql", () => {
  test("viewer is null when anonymous and the signed-in account", async () => {
    const h = await harness();
    const anonymous = await h.client.query<{ viewer: null }>(VIEWER);
    expect(anonymous.data?.viewer).toBeNull();

    const user = await h.account();
    const result = await h.client.query<{ viewer: Record<string, unknown> }>(
      VIEWER,
      { headers: user.headers },
    );

    expect(result.errors).toBeUndefined();
    expect(result.data?.viewer).toEqual({
      id: user.principal.accountId,
      email: user.email,
      name: "Ada",
      emailVerified: true,
      locale: "EN",
      hasSecondFactor: false,
      sessionConfirmedUntil: new Date(
        h.clock.now().getTime() + 10 * 60_000,
      ).toISOString(),
    });
  });

  test("a credential that names nobody is 401, never a guest", async () => {
    const h = await harness();
    const result = await h.client.query(VIEWER, {
      headers: { authorization: "Bearer spec-nobody" },
    });
    expect(result.response.status).toBe(401);
    expect(result.errors?.[0]?.extensions?.code).toBe(
      "auth.errors.unauthenticated",
    );
  });
});
