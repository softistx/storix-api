import { describe, expect, test } from "bun:test";
import { world } from "../../../test/workspaces.harness";

const SETTINGS = `{ trashDays versionsMax versionsDays linkMaxDays linkPasswordRequired }`;
const READ = `query { workspace { settings ${SETTINGS} } }`;
const UPDATE = `mutation($input: WorkspaceSettingsInput!) { updateWorkspaceSettings(input: $input) ${SETTINGS} }`;

describe("workspace settings", () => {
  test("read as defaults, changed field by field, never below their range", async () => {
    const w = await world();
    const { id, owner } = await w.workspaceOf();
    const at = { workspace: id };
    const first = await w.send(owner, READ, at);
    expect(first.data?.["workspace"]).toEqual({
      settings: {
        trashDays: 30,
        versionsMax: 20,
        versionsDays: 90,
        linkMaxDays: 365,
        linkPasswordRequired: false,
      },
    });
    const changed = await w.send(owner, UPDATE, {
      ...at,
      variables: { input: { trashDays: 7 } },
    });
    expect(changed.data?.["updateWorkspaceSettings"]).toEqual({
      trashDays: 7,
      versionsMax: 20,
      versionsDays: 90,
      linkMaxDays: 365,
      linkPasswordRequired: false,
    });
    const refused = await w.send(owner, UPDATE, {
      ...at,
      variables: { input: { versionsMax: 0 } },
    });
    expect(refused.errors?.[0]?.extensions?.["code"]).toBe(
      "validation.errors.invalid-input",
    );
  });

  test("the link policy changes within its range and is audited by name", async () => {
    const w = await world();
    const { id, owner } = await w.workspaceOf();
    const at = { workspace: id };
    const changed = await w.send(owner, UPDATE, {
      ...at,
      variables: { input: { linkMaxDays: 30, linkPasswordRequired: true } },
    });
    expect(changed.data?.["updateWorkspaceSettings"]).toMatchObject({
      linkMaxDays: 30,
      linkPasswordRequired: true,
    });
    for (const linkMaxDays of [0, 4000]) {
      const refused = await w.send(owner, UPDATE, {
        ...at,
        variables: { input: { linkMaxDays } },
      });
      expect(refused.errors?.[0]?.extensions?.["code"]).toBe(
        "validation.errors.invalid-input",
      );
    }
    const audit = await w.send(
      owner,
      "query { auditEvents(first: 10) { nodes { action meta } } }",
      at,
    );
    expect(JSON.stringify(audit.data)).toContain("linkProtectionRequired");
  });

  test("AI is off by default, refused without a provider", async () => {
    const w = await world();
    const { id, owner } = await w.workspaceOf();
    const at = { workspace: id };
    const read = `query { workspace { settings { aiEnabled aiMonthlyFiles } } }`;
    const update = `mutation($input: WorkspaceSettingsInput!) { updateWorkspaceSettings(input: $input) { aiEnabled } }`;
    expect((await w.send(owner, read, at)).data?.["workspace"]).toEqual({
      settings: { aiEnabled: false, aiMonthlyFiles: 500 },
    });
    const refused = await w.send(owner, update, {
      ...at,
      variables: { input: { aiEnabled: true } },
    });
    expect(refused.errors?.[0]?.extensions?.["code"]).toBe(
      "ai.errors.disabled",
    );
    for (const aiMonthlyFiles of [0, 100_001]) {
      const out = await w.send(owner, update, {
        ...at,
        variables: { input: { aiMonthlyFiles } },
      });
      expect(out.errors?.[0]?.extensions?.["code"]).toBe(
        "validation.errors.invalid-input",
      );
    }
    const status = await w.send(
      owner,
      `query { workspaceAi { available provider model usedThisMonth } }`,
      at,
    );
    expect(status.data?.["workspaceAi"]).toEqual({
      available: false,
      provider: null,
      model: null,
      usedThisMonth: 0,
    });
  });

  test("with a provider, a manager turns AI on and a stranger cannot", async () => {
    const w = await world({ ai: { provider: "ollama", model: "vision" } });
    const { id, owner } = await w.workspaceOf();
    const other = await w.workspaceOf();
    const at = { workspace: id };
    const update = `mutation { updateWorkspaceSettings(input: { aiEnabled: true }) { aiEnabled } }`;
    const status = `query { workspaceAi { available provider model monthlyFiles } }`;
    const refused = await w.send(other.owner, update, at);
    expect(refused.errors).toBeDefined();
    expect((await w.send(other.owner, status, at)).errors).toBeDefined();
    const on = await w.send(owner, update, at);
    expect(on.data?.["updateWorkspaceSettings"]).toEqual({ aiEnabled: true });
    expect((await w.send(owner, status, at)).data?.["workspaceAi"]).toEqual({
      available: true,
      provider: "ollama",
      model: "vision",
      monthlyFiles: 500,
    });
  });
});

describe("who changes the settings", () => {
  test("a member is refused and nothing changes", async () => {
    const w = await world();
    const workspace = await w.workspaceOf();
    const at = { workspace: workspace.id };
    const { user } = await w.join(workspace, "MEMBER");
    const refused = await w.send(user, UPDATE, {
      ...at,
      variables: { input: { trashDays: 7 } },
    });
    expect(refused.errors?.[0]?.extensions?.["code"]).toBe(
      "auth.errors.forbidden",
    );
    const read = await w.send(workspace.owner, READ, at);
    expect(read.data?.["workspace"].settings.trashDays).toBe(30);
  });
});
