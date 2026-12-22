import { describe, expect, test } from "bun:test";
import { clavixAccountsHarness } from "./clavix.accounts.harness";
import { clavixAddresses } from "./clavix.address";
import { PROFILE_TTL_SECONDS } from "./clavix.profiles";

const verified = (email: string) => ({ email, emailVerified: true });

async function setup() {
  const h = await clavixAccountsHarness();
  const logs: string[] = [];
  const follow = clavixAddresses(h.directory, (message) => logs.push(message));
  const id = await h.account("ada@storix.test");
  const account = { id, email: "ada@storix.test" };
  return { h, logs, follow, account };
}

describe("an account's address follows the provider's", () => {
  test("a changed verified address moves the account, its password kept", async () => {
    const { h, follow, account } = await setup();
    const next = verified("ada@new.storix.test");

    expect(await follow(account, next, async () => next)).toBe(true);
    const user = await h.accounts.user.get(account.id);
    expect(user).toMatchObject({
      email: "ada@new.storix.test",
      emailVerified: true,
      hasPassword: true,
    });
  });

  test("the same address, or an unverified one, is left without a read", async () => {
    const { follow, account } = await setup();
    let reads = 0;
    const refresh = async () => {
      reads += 1;
      return null;
    };

    for (const profile of [
      verified("ADA@storix.test"),
      { email: "other@storix.test", emailVerified: false },
    ]) {
      expect(await follow(account, profile, refresh)).toBe(false);
    }
    expect(reads).toBe(0);
  });

  test("a cached profile the provider no longer shows moves nothing", async () => {
    const { h, follow, account } = await setup();
    const stale = verified("stale@storix.test");

    const current = async () => verified(account.email);
    expect(await follow(account, stale, current)).toBe(false);
    const down = async () => {
      throw new Error("the users API is down");
    };
    expect(await follow(account, stale, down)).toBe(false);
    expect((await h.accounts.user.get(account.id)).email).toBe(account.email);
  });

  test("an address another account holds is left, told once without it", async () => {
    const { h, logs, follow, account } = await setup();
    await h.account("held@storix.test");
    const next = verified("held@storix.test");

    for (const _ of [1, 2]) {
      expect(await follow(account, next, async () => next)).toBe(false);
    }
    expect((await h.accounts.user.get(account.id)).email).toBe(account.email);
    expect(logs).toHaveLength(1);
    expect(logs[0]).not.toContain("@");
  });
});

describe("an address that cannot be followed", () => {
  test("is not read again for the profile's lifetime", async () => {
    const { h, account } = await setup();
    await h.account("held@storix.test");
    const next = verified("held@storix.test");
    let time = 0;
    let reads = 0;
    const follow = clavixAddresses(
      h.directory,
      () => undefined,
      () => time,
    );
    const refresh = async () => {
      reads += 1;
      return next;
    };

    for (let i = 0; i < 20; i += 1) await follow(account, next, refresh);
    expect(reads).toBe(1);
    // Another wanted address is tried at once.
    const free = verified("free@storix.test");
    expect(await follow(account, free, async () => free)).toBe(true);
    time = PROFILE_TTL_SECONDS * 1000 + 1;
    await follow(account, next, refresh);
    expect(reads).toBe(2);
  });
});
