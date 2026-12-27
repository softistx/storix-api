import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { tenancy } from "@/config/tenancy";
import { mediaWorld } from "../storage/storage.media.harness";
import { logoPrefix, workspacesMongo } from "./index";

const FIELDS = "id name logoKey iconName";
const UPDATE = `mutation($input: UpdateWorkspaceInput!) { updateWorkspace(input: $input) { ${FIELDS} } }`;
const READ = `{ workspace { ${FIELDS} } }`;
const ICON = "classic/solid/briefcase";
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

const { state, put, codeOf, fetchObject } = mediaWorld();

type Workspace = typeof state.wsA;

const update = (
  input: Record<string, unknown>,
  workspace: Workspace = state.wsA,
  user: Workspace["owner"] | null = workspace.owner,
) =>
  state.w.send(user, UPDATE, {
    workspace: workspace.id,
    variables: { input },
  });

async function logo(workspace: Workspace = state.wsA) {
  const res = await put(
    workspace.owner,
    workspace.id,
    PNG,
    "image/png",
    "logos",
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { key: string }).key;
}

const stored = (key: string, workspace: Workspace = state.wsA) =>
  fetchObject(`${logoPrefix(workspace.id)}${key}`);

describe("updateWorkspace", () => {
  test("sets a logo, replaces it, swaps it for an icon and removes it", async () => {
    const first = await logo();
    const set = await update({ logoKey: first });
    expect(set.errors).toBeUndefined();
    expect(set.data?.["updateWorkspace"]).toMatchObject({
      logoKey: first,
      iconName: null,
    });
    const second = await logo();
    await update({ logoKey: second });
    expect(await stored(first)).toBe(404);
    expect(await stored(second)).toBe(200);
    // Setting the same one again, or renaming, keeps it.
    await update({ logoKey: second });
    await update({ name: "Kept" });
    expect(await stored(second)).toBe(200);
    const icon = await update({ iconName: ICON });
    expect(icon.data?.["updateWorkspace"]).toMatchObject({
      name: "Kept",
      logoKey: null,
      iconName: ICON,
    });
    expect(await stored(second)).toBe(404);
    const third = await logo();
    await update({ logoKey: third });
    const removed = await update({ logoKey: null });
    expect(removed.data?.["updateWorkspace"]).toMatchObject({
      logoKey: null,
      iconName: null,
    });
    expect(await stored(third)).toBe(404);
    await update({ iconName: ICON });
    const bare = await update({ iconName: null });
    expect(bare.data?.["updateWorkspace"].iconName).toBeNull();
    const read = await state.w.send(state.wsA.owner, READ, {
      workspace: state.wsA.id,
    });
    expect(read.data?.["workspace"]).toEqual(bare.data?.["updateWorkspace"]);
  });

  test("audits a name and a picture apart; an empty change writes neither", async () => {
    const events = async () => {
      const page = await state.w.send(
        state.wsB.owner,
        "{ auditEvents(first: 50) { nodes { action } } }",
        { workspace: state.wsB.id },
      );
      const nodes: { action: string }[] =
        page.data?.["auditEvents"]?.nodes ?? [];
      return nodes.map((n) => n.action);
    };
    const before = await events();
    const nothing = await update({}, state.wsB);
    expect(nothing.errors).toBeUndefined();
    expect(await events()).toEqual(before);
    await update({ name: "Both", iconName: ICON }, state.wsB);
    const added = (await events()).filter((a) => a.startsWith("workspace."));
    expect(added).toContain("workspace.rename");
    expect(added).toContain("workspace.picture");
  });

  test("refuses another workspace's key, a files key and an unknown one", async () => {
    const theirs = await logo(state.wsB);
    const files = await put(state.wsA.owner, state.wsA.id, PNG, "image/png");
    const { key: fileKey } = (await files.json()) as { key: string };
    for (const logoKey of [theirs, fileKey, crypto.randomUUID(), "nope"]) {
      const refused = await update({ logoKey });
      expect(state.w.codeOf(refused)).toBe("workspaces.errors.logo-not-found");
    }
    expect(await stored(theirs, state.wsB)).toBe(200);
  });

  test("refuses both pictures, a null name, a bad icon, a member and a stranger", async () => {
    const both = await update({ logoKey: await logo(), iconName: ICON });
    expect(state.w.codeOf(both)).toBe("workspaces.errors.logo-and-icon");
    for (const input of [{ name: null }, { iconName: "star" }]) {
      expect(state.w.codeOf(await update(input))).toBe(
        "validation.errors.invalid-input",
      );
    }
    const member = await state.w.join(state.wsA, "MEMBER");
    const asMember = await update({ iconName: ICON }, state.wsA, member.user);
    expect(state.w.codeOf(asMember)).toBe("auth.errors.forbidden");
    const stranger = await update(
      { iconName: ICON },
      state.wsA,
      state.wsB.owner,
    );
    expect(state.w.codeOf(stranger)).toBe("workspaces.errors.not-found");
    const anonymous = await update({ iconName: ICON }, state.wsA, null);
    expect(state.w.codeOf(anonymous)).toBe("auth.errors.unauthenticated");
  });

  test("a suspended workspace is read, never changed", async () => {
    const ws = await state.w.workspaceOf();
    const key = await logo(ws);
    await update({ logoKey: key }, ws);
    await workspacesMongo(tenancy.core).db.workspaces.raw.updateOne(
      { _id: new ObjectId(ws.id) },
      { $set: { suspendedAt: new Date() } },
    );
    const refused = await update({ logoKey: null }, ws);
    expect(state.w.codeOf(refused)).toBe("workspaces.errors.suspended");
    const upload = await put(ws.owner, ws.id, PNG, "image/png", "logos");
    expect(upload.status).toBe(403);
    expect(await codeOf(upload)).toBe("workspaces.errors.suspended");
    const read = await state.w.send(ws.owner, READ, { workspace: ws.id });
    expect(read.data?.["workspace"].logoKey).toBe(key);
    expect(await stored(key, ws)).toBe(200);
  });
});
