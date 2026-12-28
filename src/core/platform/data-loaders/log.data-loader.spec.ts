import { describe, expect, spyOn, test } from "bun:test";
import { platformWorld } from "~/platform.harness";
import { PlatformWorkspaces } from "../services";

const LOG = `{ platformLog(limit: 100) { items { action tenantId operator { email isSelf } workspace { id memberCount } } } }`;

interface Item {
  action: string;
  tenantId: string | null;
  operator: { email: string; isSelf: boolean } | null;
  workspace: { id: string; memberCount: number } | null;
}

describe("the platform log's names", () => {
  test("come in one read each, and are null when there is none", async () => {
    const w = await platformWorld();
    const admin = await w.operator("admin");
    const account = await w.h.account();
    const made: string[] = [];
    for (let i = 0; i < 2; i++) {
      const result = await w.send(
        admin,
        "mutation($input: CreatePlatformWorkspaceInput!) { createPlatformWorkspace(input: $input) { id } }",
        {
          variables: {
            input: { name: "N", slug: w.slug(), ownerEmail: account.email },
          },
        },
      );
      made.push(result.data?.["createPlatformWorkspace"].id);
    }
    const gone = "0123456789abcdef01234567";
    await w.operators.log.record({
      actor: "https://issuer.test#removed",
      action: "tenant.suspend",
      target: { type: "tenant", id: gone },
      tenantId: gone,
    });

    const operators = spyOn(w.operators, "list");
    const workspaces = spyOn(PlatformWorkspaces.prototype, "ofMany");
    const result = await w.send(admin, LOG);
    expect(operators.mock.calls).toHaveLength(1);
    expect(workspaces.mock.calls).toHaveLength(1);
    operators.mockRestore();
    workspaces.mockRestore();

    const items = result.data?.["platformLog"].items as Item[];
    const about = (id: string | null) =>
      items.filter((item) => item.tenantId === id);
    for (const id of made) {
      expect(about(id)).toEqual([
        {
          action: "tenant.create",
          tenantId: id,
          operator: { email: admin.email, isSelf: true },
          workspace: { id, memberCount: 1 },
        },
      ]);
    }
    expect(about(gone)).toMatchObject([{ operator: null, workspace: null }]);
    // The grant that made the admin: no operator did it, on no workspace.
    expect(about(null)).toMatchObject([{ operator: null, workspace: null }]);
  });
});
