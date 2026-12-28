import { beforeAll, describe, expect, spyOn, test } from "bun:test";
import { platformWorld } from "~/platform.harness";

type World = Awaited<ReturnType<typeof platformWorld>>;
type User = Awaited<ReturnType<World["h"]["account"]>>;

let w: World;
let admin: User;

beforeAll(async () => {
  w = await platformWorld();
  admin = await w.operator("admin");
});

const FIELDS =
  "{ id slug name status suspendedAt plan quotaBytes usedBytes memberCount }";

async function run(query: string, variables: Record<string, unknown>) {
  return w.send(admin, query, { variables });
}

const create = (slug: string, ownerEmail: string) =>
  run(
    `mutation($input: CreatePlatformWorkspaceInput!) { createPlatformWorkspace(input: $input) ${FIELDS} }`,
    { input: { name: `Name ${slug}`, slug, ownerEmail } },
  );

const act = (field: string, id: string) =>
  run(`mutation($id: ID!) { ${field}(id: $id) ${FIELDS} }`, { id });

const entries = async (tenantId: string) =>
  (await w.operators.log.page({ tenantId })).items.map((entry) => entry.action);

async function created() {
  const account = await w.h.account();
  const slug = w.slug();
  const result = await create(slug, account.email);
  const workspace = result.data?.["createPlatformWorkspace"];
  return { account, slug, workspace };
}

describe("creating a workspace", () => {
  test("makes the account its OWNER and the operator no member", async () => {
    const { account, workspace } = await created();
    expect(workspace).toMatchObject({
      status: "ACTIVE",
      plan: "FREE",
      suspendedAt: null,
      memberCount: 1,
      usedBytes: 0,
    });
    const asOwner = await w.send(account, "{ myWorkspaces { id } }");
    expect(JSON.stringify(asOwner.data)).toContain(workspace.id);
    const asOperator = await w.send(admin, "{ myWorkspaces { id } }");
    expect(JSON.stringify(asOperator.data)).not.toContain(workspace.id);
    expect(await entries(workspace.id)).toEqual(["tenant.create"]);
  });

  test("refuses an unknown or deactivated owner and a taken slug", async () => {
    expect(w.codeOf(await create(w.slug(), w.h.email()))).toBe(
      "platform.errors.account-not-found",
    );
    const gone = await w.h.account();
    await w.h.deactivate(gone.principal.accountId);
    expect(w.codeOf(await create(w.slug(), gone.email))).toBe(
      "platform.errors.account-disabled",
    );
    const { slug, account } = await created();
    expect(w.codeOf(await create(slug, account.email))).toBe(
      "workspaces.errors.slug-taken",
    );
  });
});

describe("writing a workspace", () => {
  test("suspends and restores, logging each change once", async () => {
    const { workspace } = await created();
    const first = await act("suspendWorkspace", workspace.id);
    const since = first.data?.["suspendWorkspace"].suspendedAt;
    expect(since).toBeString();
    const again = await act("suspendWorkspace", workspace.id);
    expect(again.data?.["suspendWorkspace"].suspendedAt).toBe(since);
    const restored = await act("restoreWorkspace", workspace.id);
    expect(restored.data?.["restoreWorkspace"].suspendedAt).toBeNull();
    expect((await entries(workspace.id)).sort()).toEqual([
      "tenant.create",
      "tenant.restore",
      "tenant.suspend",
    ]);
  });

  test("sets the plan and the quota, and filters on them", async () => {
    const { workspace } = await created();
    await run(
      "mutation($id: ID!) { setWorkspacePlan(id: $id, plan: BUSINESS) { id } }",
      { id: workspace.id },
    );
    await run(
      "mutation($id: ID!) { setWorkspaceQuota(id: $id, quotaBytes: 4096) { id } }",
      { id: workspace.id },
    );
    await act("suspendWorkspace", workspace.id);
    const page = await run(
      "{ platformWorkspaces(filter: { plan: BUSINESS, suspended: true }) { nodes { id quotaBytes } } }",
      {},
    );
    expect(page.data?.["platformWorkspaces"].nodes).toEqual([
      { id: workspace.id, quotaBytes: 4096 },
    ]);
  });

  test("pages newest first", async () => {
    await created();
    const { workspace } = await created();
    const query =
      "query($after: String) { platformWorkspaces(first: 1, after: $after) { nodes { id } pageInfo { endCursor hasNextPage } } }";
    const first = (await run(query, {})).data?.["platformWorkspaces"];
    expect(first.nodes[0].id).toBe(workspace.id);
    const next = await run(query, { after: first.pageInfo.endCursor });
    expect(next.data?.["platformWorkspaces"].nodes[0].id).not.toBe(
      workspace.id,
    );
    expect(w.codeOf(await run(query, { after: "nonsense" }))).toBe(
      "validation.errors.invalid-cursor",
    );
  });

  test("an unknown workspace is not found", async () => {
    for (const id of ["0123456789abcdef01234567", "nope"]) {
      expect(w.codeOf(await act("suspendWorkspace", id))).toBe(
        "workspaces.errors.not-found",
      );
    }
  });
});

describe("the platform log", () => {
  test("a write whose entry fails is rolled back", async () => {
    const { workspace, account } = await created();
    const slug = w.slug();
    const record = spyOn(w.operators.log, "record").mockRejectedValue(
      new Error("the log is down"),
    );
    try {
      expect(
        (await act("suspendWorkspace", workspace.id)).errors,
      ).toBeDefined();
      expect((await create(slug, account.email)).errors).toBeDefined();
    } finally {
      record.mockRestore();
    }
    const all = await run(
      "{ platformWorkspaces(first: 100) { nodes { slug suspendedAt } } }",
      {},
    );
    const nodes = all.data?.["platformWorkspaces"].nodes as {
      slug: string;
      suspendedAt: string | null;
    }[];
    expect(
      nodes.find((node) => node.slug === workspace.slug)?.suspendedAt,
    ).toBe(null);
    expect(nodes.some((node) => node.slug === slug)).toBeFalse();
  });

  test("holds identifiers only", async () => {
    const { account, slug } = await created();
    const stored = JSON.stringify(
      await w.db.collection("_platformLog").find().toArray(),
    );
    expect(stored).toContain("tenant.create");
    expect(stored).not.toContain(account.email);
    expect(stored).not.toContain("@storix.test");
    expect(stored).not.toContain(slug);
    expect(stored).not.toContain("Name ");
  });
});

describe("reading workspaces", () => {
  const SEARCH =
    "query($search: String, $after: String) { platformWorkspaces(first: 1, after: $after, filter: { search: $search }) { totalCount nodes { id } pageInfo { endCursor } } }";

  const search = async (words: string, after?: string) =>
    (await run(SEARCH, { search: words, after })).data?.["platformWorkspaces"];

  test("finds words inside the name, in any order, accents aside", async () => {
    const account = await w.h.account();
    const tag = `z${crypto.randomUUID().slice(0, 8)}`;
    const ids: string[] = [];
    for (const name of [`Élévation ${tag}`, `Martin ${tag} Dupont`]) {
      const made = await run(
        "mutation($input: CreatePlatformWorkspaceInput!) { createPlatformWorkspace(input: $input) { id } }",
        { input: { name, slug: w.slug(), ownerEmail: account.email } },
      );
      ids.push(made.data?.["createPlatformWorkspace"].id);
    }
    expect((await search(`eVaTio ${tag}`)).nodes).toEqual([{ id: ids[0] }]);
    expect((await search(`upon artin ${tag}`)).nodes).toEqual([{ id: ids[1] }]);
    expect((await search(`${tag} absent`)).totalCount).toBe(0);
    const first = await search(tag);
    expect(first.totalCount).toBe(2);
    const next = await search(tag, first.pageInfo.endCursor);
    expect(next).toMatchObject({ totalCount: 2, nodes: [{ id: ids[0] }] });
  });

  test("reads one by its id, or not found", async () => {
    const { workspace } = await created();
    const ONE = `query($id: ID!) { platformWorkspace(id: $id) ${FIELDS} }`;
    const found = await run(ONE, { id: workspace.id });
    expect(found.data?.["platformWorkspace"]).toEqual(workspace);
    for (const id of ["0123456789abcdef01234567", "nope"]) {
      expect(w.codeOf(await run(ONE, { id }))).toBe(
        "workspaces.errors.not-found",
      );
    }
  });

  test("does not count a member who was removed", async () => {
    const workspace = await w.workspaceOf();
    const { memberId } = await w.join(workspace, "MEMBER");
    const count = async () =>
      (
        await run(
          "query($id: ID!) { platformWorkspace(id: $id) { memberCount } }",
          { id: workspace.id },
        )
      ).data?.["platformWorkspace"].memberCount;
    expect(await count()).toBe(2);
    const removed = await w.send(
      workspace.owner,
      "mutation($id: ID!) { removeMember(memberId: $id) }",
      { workspace: workspace.id, variables: { id: memberId } },
    );
    expect(removed.errors).toBeUndefined();
    expect(await count()).toBe(1);
  });

  test("tells its members since when it is read-only", async () => {
    const { workspace, account } = await created();
    const mine = async () =>
      (await w.send(account, "{ myWorkspaces { suspendedAt } }")).data?.[
        "myWorkspaces"
      ];
    expect(await mine()).toEqual([{ suspendedAt: null }]);
    const done = await act("suspendWorkspace", workspace.id);
    const suspendedAt = done.data?.["suspendWorkspace"].suspendedAt;
    expect(await mine()).toEqual([{ suspendedAt }]);
  });
});
