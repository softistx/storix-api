import { describe, expect, test } from "bun:test";
import { createMemoryMailer } from "@softistx/mail";
import { clavixLinksMongo } from "@/core/identity";
import { SPEC_ISSUER } from "@/core/identity/identity.harness";
import { platformWorld } from "~/platform.harness";
import { connection, core } from "./db";
import { createPlatformOperators } from "./operators";

describe("the operators' wiring", () => {
  test("an account is found and active through its Clavix link", async () => {
    const w = await platformWorld();
    const user = await w.h.account();
    const links = clavixLinksMongo(core);
    const subject = `subject-${crypto.randomUUID()}`;
    await links.add({ issuer: SPEC_ISSUER, subject }, user.principal.accountId);
    const operators = createPlatformOperators({
      client: connection.client,
      db: connection.client.db(`operators_spec_${crypto.randomUUID()}`),
      accounts: w.h.identity.accounts,
      links,
      issuer: SPEC_ISSUER,
      mailer: createMemoryMailer(),
      translations: undefined,
      uiOrigin: "https://storix.test",
      mailFrom: "noreply@storix.test",
      background: (task) => task(),
      clock: () => w.h.clock.now(),
    });
    // `grant` asks `findByEmail`; `require` asks `active`.
    const granted = await operators.grant({
      email: user.email,
      role: "owner",
    });
    expect(granted.subject).toBe(subject);
    const key = { issuer: SPEC_ISSUER, subject };
    expect((await operators.require(key, "manage")).role).toBe("owner");

    await w.h.deactivate(user.principal.accountId);
    // A deactivated account manages nothing (and cannot sign in at all).
    await expect(
      operators.invite(key, { email: w.h.email(), role: "viewer" }),
    ).rejects.toThrow();
  });

  test("an account with no link is nobody to the console", async () => {
    const w = await platformWorld();
    const user = await w.h.account();
    const operators = createPlatformOperators({
      client: connection.client,
      db: connection.client.db(`operators_spec_${crypto.randomUUID()}`),
      accounts: w.h.identity.accounts,
      links: clavixLinksMongo(core),
      issuer: undefined,
      mailer: createMemoryMailer(),
      translations: undefined,
      uiOrigin: "https://storix.test",
      mailFrom: "noreply@storix.test",
      background: (task) => task(),
      clock: () => new Date(),
    });
    await expect(
      operators.grant({ email: user.email, role: "owner" }),
    ).rejects.toThrow();
  });
});
