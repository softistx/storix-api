import { describe, expect, test } from "bun:test";
import {
  REISSUE_LINK,
  REVOKE_LINK,
  UPDATE_LINK,
} from "../../../../test/links.harness";
import {
  LINK_NODES,
  OPEN_LINK,
  SHARE_LINK,
  visitorWorld,
} from "../../../../test/links.visitor.harness";

const t = visitorWorld();
const PASSWORD = "correct horse battery";

async function granted() {
  const a = await t.area();
  const file = await t.file(a, a.folder.id, "a.txt");
  const { token, link } = await a.create(a.owner, { password: PASSWORD });
  const grant = await t.open(token, PASSWORD);
  const dead = async () => {
    const listed = await t.ask(LINK_NODES, { token }, grant);
    expect(a.w.codeOf(listed)).toBe("links.errors.not-found");
    expect((await t.media(file.key, grant)).status).toBe(404);
  };
  return { a, file, token, link, grant, dead };
}

describe("a link grant", () => {
  test("dies when the password is changed", async () => {
    const { a, link, dead } = await granted();
    await a.owner.send(UPDATE_LINK, {
      id: link.id,
      input: { password: "another password here" },
    });
    await dead();
  });

  test("dies when the password is removed", async () => {
    const { a, link, dead } = await granted();
    await a.owner.send(UPDATE_LINK, {
      id: link.id,
      input: { password: null },
    });
    await dead();
  });

  test("dies with revocation", async () => {
    const { a, link, dead } = await granted();
    await a.owner.send(REVOKE_LINK, { id: link.id });
    await dead();
  });

  test("dies with re-issue, under the old token and the new", async () => {
    const { a, file, link, grant, dead } = await granted();
    const again = await a.owner.send(REISSUE_LINK, { id: link.id });
    const reissued = again.data?.["reissueShareLink"] as unknown;
    const { token } = reissued as { token: string };

    await dead();
    const listed = await t.ask(LINK_NODES, { token }, grant);
    expect(a.w.codeOf(listed)).toBe("links.errors.not-found");
    expect((await t.media(file.key, grant)).status).toBe(404);
  });
});

describe("a link's password", () => {
  test("locks after 5 wrong tries, and the right one is not tried then", async () => {
    const a = await t.area();
    const { token } = await a.create(a.owner, { password: PASSWORD });
    for (let i = 0; i < 5; i++) {
      const wrong = await t.ask(OPEN_LINK, { token, password: `no ${i}` });
      expect(a.w.codeOf(wrong)).toBe("links.errors.password");
    }

    const right = await t.ask(OPEN_LINK, { token, password: PASSWORD });

    // The wait is what is left of the 10 minute window.
    const refused = right.errors?.[0]?.extensions as {
      code: string;
      retryAfter: number;
      params: { minutes: number };
    };
    expect(refused.code).toBe("links.errors.locked");
    expect(refused.retryAfter).toBeGreaterThan(0);
    expect(refused.retryAfter).toBeLessThanOrEqual(600);
    expect(refused.params.minutes).toBe(Math.ceil(refused.retryAfter / 60));
    const shown = await t.ask(SHARE_LINK, { token });
    const link = shown.data?.["shareLink"] as unknown;
    expect((link as { retryAfter: number }).retryAfter).toBeGreaterThan(0);
  });

  test("forgives the right password, so it can be passed again and again", async () => {
    const a = await t.area();
    const { token } = await a.create(a.owner, { password: PASSWORD });

    for (let i = 0; i < 8; i++) await t.open(token, PASSWORD);
  });

  test("does not count a missing password", async () => {
    const a = await t.area();
    const { token } = await a.create(a.owner, { password: PASSWORD });
    for (let i = 0; i < 8; i++) {
      const none = await t.ask(OPEN_LINK, { token });
      expect(a.w.codeOf(none)).toBe("links.errors.password");
    }

    await t.open(token, PASSWORD);
  });
});
