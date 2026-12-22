import { describe, expect, test } from "bun:test";
import { clavixAccountsHarness } from "./clavix.accounts.harness";

const issuer = "https://tenant.example.test";

describe("the account of a signed-in person", () => {
  test("a subject that differs from the account id resolves to the old account, then by its link", async () => {
    const h = await clavixAccountsHarness();
    const old = await h.account("ada@storix.test");
    h.person("another-subject", { email: "Ada@storix.test" });
    const key = { issuer, subject: "another-subject" };

    expect(await h.resolve(key)).toEqual({ accountId: old });
    h.users.clear();
    expect(await h.resolve(key)).toEqual({ accountId: old });
    expect(await h.counts()).toEqual({ accounts: 1, links: 1 });
  });

  test("a link decides before the address does", async () => {
    const h = await clavixAccountsHarness();
    const old = await h.account("ada@storix.test");
    await h.links.add({ issuer, subject: "s1" }, old);
    h.person("s1", { email: "other@storix.test", emailVerified: false });

    expect(await h.resolve({ issuer, subject: "s1" })).toEqual({
      accountId: old,
    });
    expect(await h.links.add({ issuer, subject: "s1" }, "someone-else")).toBe(
      old,
    );
  });

  test("a verified address takes a never-proved account and drops its password", async () => {
    const h = await clavixAccountsHarness();
    const old = await h.account("ada@storix.test");
    h.person("s1", { email: "ada@storix.test" });

    await h.resolve({ issuer, subject: "s1" });
    const user = await h.accounts.user.get(old);
    expect(user.emailVerified).toBe(true);
    expect(user.hasPassword).toBe(false);
  });

  test("an address nobody holds makes one verified account", async () => {
    const h = await clavixAccountsHarness();
    h.person("s1", {
      email: "new@storix.test",
      name: null,
      givenName: "Grace",
      familyName: "Hopper",
      locale: "fr-CA",
    });

    const result = await h.resolve({ issuer, subject: "s1" });
    const user = await h.accounts.user.findByEmail("new@storix.test");
    expect(result).toEqual({ accountId: user?.id ?? "" });
    expect(user).toMatchObject({
      name: "Grace Hopper",
      locale: "fr",
      emailVerified: true,
      hasPassword: false,
    });
  });

  test("parallel first requests leave one account and one link", async () => {
    const h = await clavixAccountsHarness();
    h.person("s1", { email: "new@storix.test" });
    const key = { issuer, subject: "s1" };

    const results = await Promise.all([1, 2, 3, 4].map(() => h.resolve(key)));
    expect(new Set(results.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(results[0]).toHaveProperty("accountId");
    expect(await h.counts()).toEqual({ accounts: 1, links: 1 });
  });

  test("the same subject under another issuer is another person", async () => {
    const h = await clavixAccountsHarness();
    h.person("s1", { email: "one@storix.test" });
    const first = await h.resolve({ issuer, subject: "s1" });
    h.person("s1", { email: "two@storix.test" });
    const second = await h.resolve({
      issuer: "https://other.example.test",
      subject: "s1",
    });

    expect(second).not.toEqual(first);
    expect(await h.counts()).toEqual({ accounts: 2, links: 2 });
  });

  test("an unverified address matches no account and makes none", async () => {
    const h = await clavixAccountsHarness();
    await h.account("ada@storix.test");
    h.person("s1", { email: "ada@storix.test", emailVerified: false });
    h.person("s2", { email: "new@storix.test", emailVerified: false });

    for (const subject of ["s1", "s2"]) {
      expect(await h.resolve({ issuer, subject })).toEqual({
        refused: "unverified-email",
      });
    }
    expect(await h.counts()).toEqual({ accounts: 1, links: 0 });
  });

  test("an unknown or deactivated person or account is refused", async () => {
    const h = await clavixAccountsHarness();
    const old = await h.account("ada@storix.test");
    await h.accounts.user.setActive({ id: old }, false);
    h.person("s1", { email: "ada@storix.test" });
    h.person("s2", { email: "new@storix.test", active: false });

    expect(await h.resolve({ issuer, subject: "nobody" })).toEqual({
      refused: "unknown-user",
    });
    for (const subject of ["s1", "s2"]) {
      expect(await h.resolve({ issuer, subject })).toEqual({
        refused: "inactive",
      });
    }
    expect(await h.counts()).toEqual({ accounts: 1, links: 0 });
  });
});
