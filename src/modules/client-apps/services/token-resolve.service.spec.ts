import { describe, expect, spyOn, test } from "bun:test";
import { tenancy, store as tenants } from "@/config/tenancy";
import { clientsWorld } from "../../../../test/client-apps.harness";
import { CREATE } from "../../../../test/nodes.harness";
import {
  mintingClient,
  switchableTokens,
} from "../../../../test/tokens.harness";
import { TRASH } from "../../../../test/trash.harness";
import type { TokenMode } from "../tokens.rules";
import { type PresentedToken, resolveToken } from "./token-resolve.service";

const store = switchableTokens();
const world = clientsWorld({ tokens: store.open });
const { app, mint, change, revokeApp } = mintingClient(world);
const ORIGIN = "https://a.example";

const resolve = (presented: PresentedToken, now?: Date) =>
  resolveToken(
    {
      core: tenancy.core,
      databaseOf: (id) => tenants.databaseOf(id),
      tokens: store.facade,
    },
    presented,
    now,
  );

const refused = async (call: Promise<unknown>, slug: string) =>
  expect(call).rejects.toMatchObject({
    extensions: { code: `tokens.errors.${slug}` },
  });

// An app with a folder in its space, and a token of that folder.
async function held(mode: TokenMode = "READ") {
  const a = await app();
  const folder = async (parentId: string, name: string) => {
    const made = await world.ask(a.app.clientId, a.workspace.id, CREATE, {
      parentId,
      name,
    });
    return made.data?.["createFolder"].id as string;
  };
  const opened = await folder(a.app.rootFolderId, "opened");
  const child = await folder(opened, "child");
  const beside = await folder(a.app.rootFolderId, "beside");
  const result = await mint(a, { folderId: opened, mode });
  const token = result.data?.["mintAccessToken"].token as string;
  const at = (extra: Partial<PresentedToken> = {}): PresentedToken => ({
    token,
    origin: ORIGIN,
    mode: "READ",
    nodeId: child,
    ...extra,
  });
  const trash = (id: string) =>
    world.ask(a.app.clientId, a.workspace.id, TRASH, { ids: [id] });
  return { a, opened, child, beside, token, at, trash };
}

describe("resolveToken", () => {
  test("answers the record and the node, on the folder and below it", async () => {
    const t = await held("UPLOAD");
    for (const nodeId of [t.opened, t.child]) {
      for (const mode of ["READ", "UPLOAD"] as const) {
        const found = await resolve(t.at({ nodeId, mode }));
        expect(found).toMatchObject({ folderId: t.opened, mode: "UPLOAD" });
        expect(found.node._id.toHexString()).toBe(nodeId);
      }
    }
  });

  test("refuses an unknown or expired token", async () => {
    const t = await held();
    await refused(resolve(t.at({ token: "stxt_unknown" })), "invalid");
    await refused(resolve(t.at({ token: "other" })), "invalid");
    await refused(resolve(t.at(), new Date(Date.now() + 901_000)), "invalid");
  });

  test("refuses another origin, even an allowed one", async () => {
    const t = await held();
    for (const origin of ["", "https://b.example", "https://c.example"]) {
      await refused(resolve(t.at({ origin })), "origin");
    }
  });

  test("refuses to upload with a READ token", async () => {
    const t = await held();
    await refused(resolve(t.at({ mode: "UPLOAD" })), "mode");
  });

  test("refuses what is outside the folder or no longer live", async () => {
    const t = await held();
    for (const nodeId of [t.a.app.rootFolderId, t.beside, "nope"]) {
      await refused(resolve(t.at({ nodeId })), "outside-folder");
    }
    await t.trash(t.child);
    await refused(resolve(t.at()), "outside-folder");
    await t.trash(t.opened);
    await refused(resolve(t.at({ nodeId: t.opened })), "outside-folder");
  });

  test("a disabled app, a removed scope or a revoked app ends its tokens", async () => {
    for (const end of [
      (a: Parameters<typeof revokeApp>[0]) => change(a, { enabled: false }),
      (a: Parameters<typeof revokeApp>[0]) =>
        change(a, { scopes: ["FILES_READ"] }),
      (a: Parameters<typeof revokeApp>[0]) => revokeApp(a),
    ]) {
      const t = await held();
      await end(t.a);
      await refused(resolve(t.at()), "invalid");
    }
  });

  test("a removed origin ends its own tokens only", async () => {
    const t = await held();
    const other = await mint(t.a, {
      folderId: t.opened,
      origin: "https://b.example",
    });
    await change(t.a, { allowedOrigins: ["https://b.example"] });
    await refused(resolve(t.at()), "invalid");
    const kept = other.data?.["mintAccessToken"].token as string;
    await resolve(t.at({ token: kept, origin: "https://b.example" }));
  });

  test("an app ended while Redis is down stays refused once it is back", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    const disabled = await held();
    const revoked = await held();
    const cut = await held();
    store.down = true;
    await refused(resolve(disabled.at()), "unavailable");
    expect(
      (await change(disabled.a, { enabled: false })).errors,
    ).toBeUndefined();
    expect((await revokeApp(revoked.a)).errors).toBeUndefined();
    const removed = await change(cut.a, {
      allowedOrigins: ["https://b.example"],
    });
    expect(removed.errors).toBeUndefined();
    store.down = false;
    await refused(resolve(disabled.at()), "client-inactive");
    await refused(resolve(revoked.at()), "client-inactive");
    await refused(resolve(cut.at()), "origin");
    // Enabled again, or the origin allowed again: what ended stays ended.
    await change(disabled.a, { enabled: true });
    await change(cut.a, { allowedOrigins: [ORIGIN] });
    await refused(resolve(disabled.at()), "invalid");
    await refused(resolve(cut.at()), "invalid");
    log.mockRestore();
  });
});
