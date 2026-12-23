import { describe, expect, spyOn, test } from "bun:test";
import { hashToken } from "@/core/shared/secrets.utils";
import { clientsWorld } from "../../../../test/client-apps.harness";
import { CREATE } from "../../../../test/nodes.harness";
import {
  MINT,
  mintingClient,
  REVOKE_TOKEN,
  switchableTokens,
  tokenInput,
} from "../../../../test/tokens.harness";

const store = switchableTokens();
const world = clientsWorld({ tokens: store.open });
const { ctx, codeOf } = world;
const { app, mint, change, revokeApp } = mintingClient(world);

const AUDIT = `query($action: String!) { auditEvents(filter: { action: $action }) { nodes { action actor { type } target { id } meta } } }`;

describe("mintAccessToken", () => {
  test("answers a prefixed token and its expiry, and stores only its hash", async () => {
    const a = await app();
    const before = Date.now();
    const result = await mint(a);
    const { token, expiresAt } = result.data?.["mintAccessToken"] ?? {};
    expect(token).toMatch(/^stxt_[A-Za-z0-9_-]{43}$/);
    const ttl = Date.parse(expiresAt) - before;
    expect(ttl).toBeGreaterThan(899_000);
    expect(ttl).toBeLessThan(960_000);
    expect(await store.inner().find(hashToken(token))).toMatchObject({
      folderId: a.app.rootFolderId,
      subject: "visitor-1",
      mode: "READ",
    });
    const all = (await ctx.client.send("KEYS", ["*"])) as string[];
    expect(all.join(" ")).not.toContain(token.slice(5));
  });

  test("takes a folder inside the app's space only", async () => {
    const a = await app();
    const made = await world.ask(a.app.clientId, a.workspace.id, CREATE, {
      parentId: a.app.rootFolderId,
      name: "inside",
    });
    const inside = made.data?.["createFolder"].id;
    expect((await mint(a, { folderId: inside })).errors).toBeUndefined();
    const other = await world.bind(a.workspace, { name: "Other" });
    for (const folderId of [other.rootFolderId, "nope", "0".repeat(24)]) {
      expect(codeOf(await mint(a, { folderId }))).toBe(
        "nodes.errors.not-found",
      );
    }
  });

  test("refuses an origin, a lifetime, a subject or a limit it may not take", async () => {
    const a = await app();
    const wrong = await mint(a, { origin: "https://elsewhere.example" });
    expect(codeOf(wrong)).toBe("tokens.errors.origin");
    for (const bad of [
      { ttlSeconds: 59 },
      { ttlSeconds: 3601 },
      { subject: "" },
      { subject: "s".repeat(101) },
      { accept: ["images"] },
      { maxBytes: 0 },
      { maxFiles: 0 },
    ]) {
      expect((await mint(a, bad)).errors?.length).toBeGreaterThan(0);
    }
    for (const ttlSeconds of [60, 3600]) {
      expect((await mint(a, { ttlSeconds })).errors).toBeUndefined();
    }
  });

  test("is a client's with TOKENS_MINT alone", async () => {
    const a = await app();
    const person = await ctx.w.send(a.workspace.owner, MINT, {
      workspace: a.workspace.id,
      variables: tokenInput(a.app.rootFolderId),
    });
    expect(codeOf(person)).toBe("auth.errors.forbidden");
    const revoking = await ctx.w.send(a.workspace.owner, REVOKE_TOKEN, {
      workspace: a.workspace.id,
      variables: { token: "stxt_x" },
    });
    expect(codeOf(revoking)).toBe("auth.errors.forbidden");
    const plain = await app({ scopes: ["FILES_READ"] });
    expect(codeOf(await mint(plain))).toBe("client-apps.errors.forbidden");
  });
});

describe("revokeAccessToken", () => {
  test("ends the app's own token, and tells nothing of another's", async () => {
    const a = await app();
    const b = await world.bind(a.workspace, {
      name: "Other",
      scopes: ["TOKENS_MINT"],
    });
    const token = (await mint(a)).data?.["mintAccessToken"].token;
    const by = async (clientId: string, value: string) =>
      (
        await world.ask(clientId, a.workspace.id, REVOKE_TOKEN, {
          token: value,
        })
      ).data?.["revokeAccessToken"];
    expect(await by(b.clientId, token)).toBe(true);
    expect(await by(a.app.clientId, "stxt_unknown")).toBe(true);
    expect(await store.inner().find(hashToken(token))).not.toBeNull();
    expect(await by(a.app.clientId, token)).toBe(true);
    expect(await store.inner().find(hashToken(token))).toBeNull();
  });
});

describe("audit", () => {
  test("records mint and revoke under the client, without the token", async () => {
    const a = await app();
    const token = (await mint(a)).data?.["mintAccessToken"].token;
    await world.ask(a.app.clientId, a.workspace.id, REVOKE_TOKEN, { token });
    for (const action of ["access.mint", "access.revoke"]) {
      const read = await ctx.w.send(a.workspace.owner, AUDIT, {
        workspace: a.workspace.id,
        variables: { action },
      });
      const [event, ...rest] = read.data?.["auditEvents"].nodes ?? [];
      expect(rest).toHaveLength(0);
      expect(event).toMatchObject({
        actor: { type: "CLIENT" },
        target: { id: a.app.rootFolderId },
        meta: {
          subject: "visitor-1",
          folder: a.app.rootFolderId,
          mode: "READ",
          origin: "https://a.example",
        },
      });
      const text = JSON.stringify(event);
      expect(text).not.toContain(token.slice(5));
      expect(text).not.toContain(hashToken(token));
    }
  });
});

describe("a mint racing the end of its app", () => {
  const races = [
    [
      "disabled",
      (a: Parameters<typeof change>[0]) => change(a, { enabled: false }),
      "tokens.errors.client-inactive",
    ],
    [
      "revoked",
      (a: Parameters<typeof change>[0]) => revokeApp(a),
      "tokens.errors.client-inactive",
    ],
    [
      "without its scope",
      (a: Parameters<typeof change>[0]) =>
        change(a, { scopes: ["FILES_READ"] }),
      "tokens.errors.client-inactive",
    ],
    [
      "without its origin",
      (a: Parameters<typeof change>[0]) =>
        change(a, { allowedOrigins: ["https://b.example"] }),
      "tokens.errors.invalid",
    ],
  ] as const;

  for (const [name, end, code] of races) {
    for (const when of ["before", "after"] as const) {
      test(`an app ${name} ${when} the token is stored gets none`, async () => {
        const a = await app();
        let hash = "";
        store.hooks[when] = async (saved) => {
          hash = saved;
          await end(a);
        };
        const result = await mint(a);
        expect(codeOf(result)).toBe(code);
        expect(result.data?.["mintAccessToken"] ?? null).toBeNull();
        expect(hash).not.toBe("");
        expect(await store.inner().find(hash)).toBeNull();
      });
    }
  }
});

describe("without Redis", () => {
  test("mints and revokes nothing (503)", async () => {
    const a = await app();
    const log = spyOn(console, "error").mockImplementation(() => {});
    store.down = true;
    const minted = await mint(a);
    expect(codeOf(minted)).toBe("tokens.errors.unavailable");
    const revoked = await world.ask(
      a.app.clientId,
      a.workspace.id,
      REVOKE_TOKEN,
      { token: "stxt_x" },
    );
    expect(codeOf(revoked)).toBe("tokens.errors.unavailable");
    store.down = false;
    log.mockRestore();
  });
});
