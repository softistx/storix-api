import { describe, expect, test } from "bun:test";
import { clavixAccounts } from "./clavix.accounts";
import { clavixAccountsHarness } from "./clavix.accounts.harness";

const issuer = "https://tenant.example.test";
const ADDRESS = "ada@storix.test";
const CONFLICT = { refused: "address-conflict" } as const;

// An account and the first subject linked to it, then a second subject that
// verified the same address.
async function reused() {
  const h = await clavixAccountsHarness();
  h.person("s1", { email: ADDRESS });
  const first = await h.resolve({ issuer, subject: "s1" });
  if (!("accountId" in first)) throw new Error("the first sign-in failed");
  h.person("s2", { email: ADDRESS });
  const second = () => h.resolve({ issuer, subject: "s2" });
  return { h, accountId: first.accountId, second };
}

describe("an address another subject's account holds", () => {
  test("after its owner changed address: the account moves, the newcomer gets their own", async () => {
    const { h, accountId, second } = await reused();
    h.person("s1", { email: "ada@new.storix.test" });

    const result = await second();
    expect(result).toHaveProperty("accountId");
    expect(result).not.toEqual({ accountId });
    expect((await h.accounts.user.get(accountId)).email).toBe(
      "ada@new.storix.test",
    );
    expect(await h.resolve({ issuer, subject: "s1" })).toEqual({ accountId });
    expect(await h.counts()).toEqual({ accounts: 2, links: 2 });
  });

  test.each([
    ["was deleted", null],
    ["shows the same address", { email: ADDRESS, emailVerified: true }],
    ["has no verified address", { email: "x@s.test", emailVerified: false }],
  ])("is refused when its owner %s", async (_, owner) => {
    const { h, accountId, second } = await reused();
    if (owner) h.person("s1", owner);
    else h.users.delete("s1");

    expect(await second()).toEqual(CONFLICT);
    expect((await h.accounts.user.get(accountId)).email).toBe(ADDRESS);
    expect(await h.counts()).toEqual({ accounts: 1, links: 1 });
  });

  test("is refused for a backfilled link whose subject the provider does not know", async () => {
    const h = await clavixAccountsHarness();
    const old = await h.account(ADDRESS);
    await h.links.add({ issuer, subject: old }, old);
    h.person("s2", { email: ADDRESS });

    expect(await h.resolve({ issuer, subject: "s2" })).toEqual(CONFLICT);
    const user = await h.accounts.user.get(old);
    expect(user.hasPassword).toBe(true);
    expect(await h.counts()).toEqual({ accounts: 1, links: 1 });
  });

  test("fails, linking nothing, while the provider cannot answer for its owner", async () => {
    const { h, second } = await reused();
    h.down.add("s1");

    await expect(second()).rejects.toThrow("the users API is down");
    expect(await h.counts()).toEqual({ accounts: 1, links: 1 });
  });

  test("is refused when its owner's new address is held by a third account", async () => {
    const { h, accountId, second } = await reused();
    await h.account("third@storix.test");
    h.person("s1", { email: "third@storix.test" });

    expect(await second()).toEqual(CONFLICT);
    expect((await h.accounts.user.get(accountId)).email).toBe(ADDRESS);
    expect(await h.counts()).toEqual({ accounts: 2, links: 1 });
  });

  test("parallel first requests of the newcomer make one account", async () => {
    const { h, second } = await reused();
    h.person("s1", { email: "ada@new.storix.test" });

    const results = await Promise.all([second(), second(), second()]);
    expect(new Set(results.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(await h.counts()).toEqual({ accounts: 2, links: 2 });
  });
});

describe("two subjects signing in at once with one address", () => {
  test("only one takes the account", async () => {
    const h = await clavixAccountsHarness();
    const old = await h.account(ADDRESS);
    h.person("s1", { email: ADDRESS });
    h.person("s2", { email: ADDRESS });

    const results = await Promise.all(
      ["s1", "s2"].map((subject) => h.resolve({ issuer, subject })),
    );
    expect(results).toContainEqual({ accountId: old });
    expect(results).toContainEqual(CONFLICT);
    expect(await h.counts()).toEqual({ accounts: 1, links: 1 });
  });
});

describe("an operator link added while a first sign-in runs", () => {
  test("takes back the link made by address and refuses", async () => {
    const h = await clavixAccountsHarness();
    h.person("s1", { email: ADDRESS });
    const old = await h.account(ADDRESS);
    const resolve = clavixAccounts({
      links: {
        ...h.links,
        add: async (key, accountId, via) => {
          await h.links.add({ issuer, subject: "operator" }, accountId);
          return h.links.add(key, accountId, via);
        },
      },
      machine: { user: async () => h.users.get("s1") ?? null },
      directory: h.directory,
      log: () => undefined,
    });

    expect(await resolve({ issuer, subject: "s1" })).toEqual(CONFLICT);
    expect(await h.links.subjectsOf(issuer, old)).toEqual(["operator"]);
  });
});
