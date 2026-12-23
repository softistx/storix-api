import { describe, expect, test } from "bun:test";
import { APPS, clientsWorld } from "../../test/client-apps.harness";
import { CREATE } from "../../test/nodes.harness";
import { rateLimited } from "../i18n/fail";
import type { Limits } from "./rate-limits";

const throttled = new Set<string>();
const counted: string[] = [];
const pass = async () => undefined;
const limits: Limits = {
  workspaceCreate: pass,
  invitationSend: pass,
  invitationCode: pass,
  publicAddress: async () => undefined,
  publicToken: async () => undefined,
  clientRequest: async (clientId) => {
    counted.push(clientId);
    if (throttled.has(clientId)) throw rateLimited(30);
  },
};

const { ctx, bound, bind, ask, machine, codeOf } = clientsWorld({ limits });

const PROBE = "{ roots { id } }";

describe("what a client's requests leave behind", () => {
  test("is limited per client, before its binding is read", async () => {
    const { workspace, app } = await bound({ clientId: "busy" });
    throttled.add("busy");
    const slowed = await ask(app.clientId, workspace.id, PROBE);
    expect(slowed.response.status).toBe(429);
    const stranger = await ask("busy", "0123456789abcdef01234567", PROBE);
    expect(stranger.response.status).toBe(429);
    throttled.delete("busy");
    expect((await ask("busy", workspace.id, PROBE)).errors).toBeUndefined();
    expect(counted.filter((id) => id === "busy")).toHaveLength(3);
  });

  test("stamps the last use, at most once a minute", async () => {
    const { workspace, app } = await bound();
    expect(app.lastUsedAt).toBeNull();
    const lastUsedAt = async () => {
      const listed = await ctx.w.send(workspace.owner, APPS, {
        workspace: workspace.id,
      });
      return listed.data?.["clientApps"][0].lastUsedAt as string | null;
    };
    await ask(app.clientId, workspace.id, PROBE);
    // The stamp is not waited for by the request.
    let first: string | null = null;
    for (let tries = 0; tries < 50 && !first; tries++) {
      first = await lastUsedAt();
      if (!first) await Bun.sleep(20);
    }
    expect(first).not.toBeNull();
    await ask(app.clientId, workspace.id, PROBE);
    await Bun.sleep(50);
    expect(await lastUsedAt()).toBe(first);
  });

  test("records its writes as the client, and counts them in the workspace", async () => {
    const { workspace, app } = await bound({ name: "Shop" });
    const at = { workspace: workspace.id };
    const used = async () => {
      const read = await ctx.w.send(
        workspace.owner,
        "{ storage { usedBytes } }",
        at,
      );
      return read.data?.["storage"].usedBytes as number;
    };
    const before = await used();
    const up = await machine(app.clientId, workspace.id, "/media/files", {
      method: "PUT",
      body: "hello",
      headers: { "content-type": "text/plain", "content-length": "5" },
    });
    const { key } = (await up.json()) as { key: string };
    const added = await ask(
      app.clientId,
      workspace.id,
      "mutation($input: AddFileInput!) { addFile(input: $input) { id } }",
      { input: { key, name: "a.txt", parentId: app.rootFolderId } },
    );
    expect(added.errors).toBeUndefined();
    expect((await used()) - before).toBe(5);

    const log = await ctx.w.send(
      workspace.owner,
      "{ auditEvents(first: 20) { nodes { action actor { type id label } } } }",
      at,
    );
    const event = log.data?.["auditEvents"].nodes.find(
      (e: { action: string }) => e.action === "file.add",
    );
    expect(event?.actor).toEqual({
      type: "CLIENT",
      id: app.id,
      label: "Shop",
    });
  });

  test("goes on when the admin who bound it leaves", async () => {
    const workspace = await ctx.w.workspaceOf();
    const { user: admin } = await ctx.w.join(workspace, "ADMIN");
    const app = await bind(
      { id: workspace.id, owner: admin },
      { clientId: "stays" },
    );
    const left = await ctx.w.send(admin, "mutation { leaveWorkspace }", {
      workspace: workspace.id,
    });
    expect(left.errors).toBeUndefined();
    const write = await ask(app.clientId, workspace.id, CREATE, {
      parentId: app.rootFolderId,
      name: "Still here",
    });
    expect(codeOf(write)).toBeUndefined();
    expect(write.errors).toBeUndefined();
  });
});
