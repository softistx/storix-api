import { describe, expect, test } from "bun:test";
import {
  APPS,
  BIND,
  CHANGE,
  type ClientAppView,
  clientsWorld,
  REVOKE,
} from "../../../../test/client-apps.harness";
import { ROOTS } from "../../../../test/nodes.harness";

const { ctx, bound, bind, codeOf } = clientsWorld();

const SCOPES = ["FILES_READ"];
const input = (clientId: string, extra: Record<string, unknown> = {}) => ({
  input: { clientId, name: "Shop", scopes: SCOPES, ...extra },
});

describe("client apps, as an admin manages them", () => {
  test("binds a client with its own folder, outside every member's roots", async () => {
    const { workspace, app } = await bound({ name: "Shop" });
    expect(app.status).toBe("ACTIVE");
    expect(app.version).toBeNumber();
    expect(app.grantedBy).toBe(workspace.owner.principal.accountId);
    const at = { workspace: workspace.id };
    const roots = await ctx.w.send(workspace.owner, ROOTS, at);
    expect(
      roots.data?.["roots"].map((n: { id: string }) => n.id),
    ).not.toContain(app.rootFolderId);
    const node = await ctx.w.send(
      workspace.owner,
      `{ node(id: "${app.rootFolderId}") { name ownerId myRole } }`,
      at,
    );
    expect(node.data?.["node"]).toEqual({
      name: "Shop",
      ownerId: `client:${app.id}`,
      myRole: "VIEWER",
    });
  });

  test("only an owner or an admin lists and binds them", async () => {
    const { workspace } = await bound();
    const at = { workspace: workspace.id };
    for (const role of ["MEMBER"] as const) {
      const { user } = await ctx.w.join(workspace, role);
      expect(codeOf(await ctx.w.send(user, APPS, at))).toBe(
        "auth.errors.forbidden",
      );
      expect(
        codeOf(
          await ctx.w.send(user, BIND, { ...at, variables: input("other") }),
        ),
      ).toBe("auth.errors.forbidden");
    }
    const { user: admin } = await ctx.w.join(workspace, "ADMIN");
    const listed = await ctx.w.send(admin, APPS, at);
    expect(listed.data?.["clientApps"]).toHaveLength(1);
  });

  test("every write asks for a fresh sign-in", async () => {
    const { workspace, app } = await bound();
    const at = { workspace: workspace.id };
    ctx.w.h.clock.advance(24 * 60 * 60 * 1000);
    for (const [query, variables] of [
      [BIND, input("late")],
      [CHANGE, { id: app.id, input: { version: app.version, name: "B" } }],
      [REVOKE, { id: app.id }],
    ] as const) {
      const result = await ctx.w.send(workspace.owner, query, {
        ...at,
        variables,
      });
      expect(codeOf(result)).toBe("auth.errors.step-up-required");
    }
    ctx.w.h.confirm(workspace.owner);
    const result = await ctx.w.send(workspace.owner, REVOKE, {
      ...at,
      variables: { id: app.id },
    });
    expect(result.errors).toBeUndefined();
  });

  test("one live binding per client; a revoked one may be bound again", async () => {
    const { workspace, app } = await bound({ clientId: "shop" });
    const at = { workspace: workspace.id };
    const again = await ctx.w.send(workspace.owner, BIND, {
      ...at,
      variables: input("shop"),
    });
    expect(codeOf(again)).toBe("client-apps.errors.already-bound");
    await ctx.w.send(workspace.owner, REVOKE, {
      ...at,
      variables: { id: app.id },
    });
    const next = await bind(workspace, { clientId: "shop" });
    expect(next.id).not.toBe(app.id);
    expect(next.rootFolderId).not.toBe(app.rootFolderId);
    const listed = await ctx.w.send(workspace.owner, APPS, at);
    expect(
      listed.data?.["clientApps"].map((a: ClientAppView) => a.status),
    ).toEqual(["ACTIVE", "REVOKED"]);
    const old = await ctx.w.send(
      workspace.owner,
      `{ node(id: "${app.rootFolderId}") { id } }`,
      at,
    );
    expect(old.errors).toBeUndefined();
  });

  test("two bindings made at once get one folder and one place", async () => {
    const workspace = await ctx.w.workspaceOf();
    const at = { workspace: workspace.id };
    const results = await Promise.all(
      [1, 2].map(() =>
        ctx.w.send(workspace.owner, BIND, { ...at, variables: input("twice") }),
      ),
    );
    expect(results.filter((r) => !r.errors)).toHaveLength(1);
    const listed = await ctx.w.send(workspace.owner, APPS, at);
    expect(listed.data?.["clientApps"]).toHaveLength(1);
  });

  test("holds at most 20 apps", async () => {
    const workspace = await ctx.w.workspaceOf();
    for (let i = 0; i < 20; i++) {
      await bind(workspace, { clientId: `c${i}` });
    }
    const over = await ctx.w.send(workspace.owner, BIND, {
      workspace: workspace.id,
      variables: input("c20"),
    });
    expect(codeOf(over)).toBe("client-apps.errors.limit");
  });

  test("keeps exact https origins, normalised, and refuses the rest", async () => {
    const workspace = await ctx.w.workspaceOf();
    const at = { workspace: workspace.id };
    const bad = await ctx.w.send(workspace.owner, BIND, {
      ...at,
      variables: input("bad", {
        allowedOrigins: ["https://a.example", "http://a.example/path"],
      }),
    });
    expect(codeOf(bad)).toBe("validation.errors.invalid-input");
    expect(JSON.stringify(bad.errors)).toContain("client-apps.errors.origin");
    expect(JSON.stringify(bad.errors)).toContain("allowedOrigins.1");
    const good = await ctx.w.send(workspace.owner, BIND, {
      ...at,
      variables: input("good", {
        allowedOrigins: [
          "HTTPS://A.example:443",
          "http://localhost:5173",
          "https://a.example",
        ],
      }),
    });
    expect(good.data?.["createClientApp"].allowedOrigins).toEqual([
      "https://a.example",
      "http://localhost:5173",
    ]);
  });

  test("changes under a version, renames its folder, disables and enables", async () => {
    const { workspace, app } = await bound();
    const at = { workspace: workspace.id };
    const change = (version: number, changes: Record<string, unknown>) =>
      ctx.w.send(workspace.owner, CHANGE, {
        ...at,
        variables: { id: app.id, input: { version, ...changes } },
      });
    const renamed = await change(app.version, {
      name: "Store",
      enabled: false,
      scopes: SCOPES,
    });
    const after = renamed.data?.["updateClientApp"] as ClientAppView;
    expect(after).toMatchObject({
      name: "Store",
      status: "DISABLED",
      scopes: SCOPES,
    });
    expect(codeOf(await change(app.version, { name: "Stale" }))).toBe(
      "client-apps.errors.conflict",
    );
    const folder = await ctx.w.send(
      workspace.owner,
      `{ node(id: "${app.rootFolderId}") { name } }`,
      at,
    );
    expect(folder.data?.["node"].name).toBe("Store");
    const enabled = await change(after.version, { enabled: true });
    expect(enabled.data?.["updateClientApp"].status).toBe("ACTIVE");
  });

  test("a revoked app, or another workspace's, is not found", async () => {
    const { workspace, app } = await bound();
    const other = await bound();
    const at = { workspace: workspace.id };
    const foreign = await ctx.w.send(workspace.owner, REVOKE, {
      ...at,
      variables: { id: other.app.id },
    });
    expect(codeOf(foreign)).toBe("client-apps.errors.not-found");
    const variables = { id: app.id };
    await ctx.w.send(workspace.owner, REVOKE, { ...at, variables });
    const twice = await ctx.w.send(workspace.owner, REVOKE, {
      ...at,
      variables,
    });
    expect(codeOf(twice)).toBe("client-apps.errors.not-found");
  });

  test("records every admin operation", async () => {
    const { workspace, app } = await bound();
    const at = { workspace: workspace.id };
    await ctx.w.send(workspace.owner, CHANGE, {
      ...at,
      variables: { id: app.id, input: { version: app.version, name: "B" } },
    });
    await ctx.w.send(workspace.owner, REVOKE, {
      ...at,
      variables: { id: app.id },
    });
    const log = await ctx.w.send(
      workspace.owner,
      "{ auditEvents(first: 20) { nodes { action target { id type } } } }",
      at,
    );
    const mine = log.data?.["auditEvents"].nodes.filter(
      (e: { target: { id: string } }) => e.target.id === app.id,
    );
    expect(mine.map((e: { action: string }) => e.action).sort()).toEqual([
      "client-app.create",
      "client-app.revoke",
      "client-app.update",
    ]);
  });
});
