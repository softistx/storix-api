import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { core } from "@/config/db";
import { workspacesMongo } from "@/core/workspaces";
import { codeOf, everyDocument } from "../../../../test/links.harness";
import {
  type Area,
  LINK_NODES,
  visitorWorld,
} from "../../../../test/links.visitor.harness";
import { storedNotices } from "../../../../test/notices.harness";
import { DROP_UPLOADS_PER_HOUR } from "../rules";

const SHARE =
  "query($token: String!) { shareLink(token: $token) { mode drop { maxFiles maxBytes accept maxFileBytes } } }";
const DROP =
  "mutation($token: String!, $key: String!, $name: String!) { addDroppedFile(token: $token, key: $key, name: $name) { name size mimeType } }";
const REVOKE = "mutation($id: ID!) { revokeShareLink(id: $id) { status } }";
const RECEIVED =
  "query($id: ID!) { node(id: $id) { links { mode maxFiles accept received { files bytes } } } }";

const world = visitorWorld();

async function dropLink(input: Record<string, unknown> = {}) {
  const area = await world.area();
  const { token, link } = await area.create(area.owner, {
    mode: "DROP",
    ...input,
  });
  return { area, token, id: link.id, grant: await world.open(token) };
}

// The answer of one `PUT /link-media/files`.
async function put(grant: string, body = "hello", type = "text/plain") {
  const response = await world.media("", grant, {
    method: "PUT",
    body,
    headers: { "content-type": type },
  });
  const json = (await response.json()) as {
    key?: string;
    errors?: { extensions: { code: string } }[];
  };
  return {
    status: response.status,
    key: json.key ?? "",
    code: json.errors?.[0]?.extensions.code,
  };
}

const add = (token: string, grant: string, key: string, name = "in.txt") =>
  world.ask(DROP, { token, key, name }, grant);

async function received(area: Area) {
  const result = await area.owner.send(RECEIVED, { id: area.folder.id });
  const node = result.data?.["node"] as unknown as {
    links: { received: { files: number; bytes: number } }[];
  };
  return node.links[0]?.received;
}

describe("a drop link's owner options", () => {
  test("are refused on a file, with a download cap, or on a view link", async () => {
    const area = await world.area();
    const file = await world.file(area, area.folder.id, "a.txt");
    const refused = [
      { nodeId: file.id, mode: "DROP" },
      { nodeId: area.folder.id, mode: "DROP", maxDownloads: 1 },
      { nodeId: area.folder.id, mode: "DROP", accept: ["nonsense"] },
      { nodeId: area.folder.id, maxFiles: 1 },
    ];
    for (const input of refused) {
      await expect(area.create(area.owner, input)).rejects.toThrow(
        "validation.errors.invalid-input",
      );
    }
  });

  test("tell the form to the holder of the grant alone", async () => {
    const { token, grant } = await dropLink({ maxFiles: 3 });
    const without = await world.ask(SHARE, { token });
    expect(without.data?.["shareLink"]).toEqual({
      mode: "DROP",
      drop: null,
    } as never);
    const held = await world.ask(SHARE, { token }, grant);
    expect(held.data?.["shareLink"]).toMatchObject({
      drop: { maxFiles: 3, maxBytes: null, accept: [] },
    });
  });
});

describe("a visitor of a drop link", () => {
  test("adds a file once, and reads nothing of the folder", async () => {
    const { area, token, grant } = await dropLink();
    const inside = await world.file(area, area.folder.id, "in.txt");
    const { key, status } = await put(grant);
    expect(status).toBe(200);
    const added = await add(token, grant, key);
    // The name as sent: the stored one would tell that `in.txt` exists.
    expect(added.data?.["addDroppedFile"]).toEqual({
      name: "in.txt",
      size: 5,
      mimeType: "text/plain",
    } as never);
    expect(codeOf(await add(token, grant, key))).toBeDefined();
    expect(await received(area)).toEqual({ files: 1, bytes: 5 });
    const listed = await world.ask(LINK_NODES, { token }, grant);
    expect(codeOf(listed)).toBe("links.errors.not-found");
    expect((await world.media(inside.key, grant)).status).toBe(404);
    expect((await world.media(key, grant)).status).toBe(404);
  });

  test("cannot register a key another grant uploaded", async () => {
    const { token, grant } = await dropLink();
    const { key } = await put(grant);
    const other = await world.open(token);
    expect(codeOf(await add(token, other, key))).toBeDefined();
    expect((await add(token, grant, key)).errors).toBeUndefined();
  });

  test("cannot upload through a view link", async () => {
    const area = await world.area();
    const { token } = await area.create(area.owner);
    expect((await put(await world.open(token))).status).toBe(404);
  });
});

describe("a drop link's caps", () => {
  test("hold under concurrent registrations", async () => {
    const { area, token, grant } = await dropLink({ maxFiles: 1 });
    const first = await put(grant);
    const second = await put(grant);
    const both = await Promise.all([
      add(token, grant, first.key, "a.txt"),
      add(token, grant, second.key, "b.txt"),
    ]);
    expect(both.map(codeOf).sort()).toEqual([
      "links.errors.drop-limit",
      undefined,
    ]);
    expect(await received(area)).toEqual({ files: 1, bytes: 5 });
    expect((await put(grant)).code).toBe("links.errors.drop-limit");
  });

  test("refuse a type and a size before storing", async () => {
    const { grant } = await dropLink({ accept: ["image/*"], maxBytes: 3 });
    expect((await put(grant)).code).toBe("links.errors.drop-limit");
    expect((await put(grant, "hello", "image/png")).code).toBe(
      "links.errors.drop-limit",
    );
  });

  test("stop an address after its uploads of the hour, on that link", async () => {
    const { token, grant } = await dropLink();
    const statuses: number[] = [];
    for (let i = 0; i <= DROP_UPLOADS_PER_HOUR; i++) {
      statuses.push((await put(grant)).status);
    }
    expect(statuses.pop()).toBe(429);
    expect(new Set(statuses)).toEqual(new Set([200]));
    expect((await put(await world.open(token))).status).toBe(429);
    expect((await put((await dropLink()).grant)).status).toBe(200);
  });

  test("refuse a grant whose link was revoked between upload and registering", async () => {
    const { area, token, id, grant } = await dropLink();
    const { key } = await put(grant);
    const revoked = await area.owner.send(REVOKE, { id });
    expect(revoked.errors).toBeUndefined();
    expect(codeOf(await add(token, grant, key))).toBe("links.errors.not-found");
    expect((await put(grant)).status).toBe(404);
  });

  test("answer a full workspace without its quota", async () => {
    const { area, token, grant } = await dropLink();
    const { key } = await put(grant);
    await workspacesMongo(core).db.workspaces.raw.updateOne(
      { _id: new ObjectId(area.workspace.id) },
      { $set: { quotaBytes: 1 } },
    );
    expect((await put(grant)).code).toBe("links.errors.drop-closed");
    const added = await add(token, grant, key);
    expect(codeOf(added)).toBe("links.errors.drop-closed");
    expect(JSON.stringify(added.errors)).not.toContain("quota");
    expect(await received(area)).toEqual({ files: 0, bytes: 0 });
  });
});

describe("what a drop leaves", () => {
  test("one notice a visit, and no token or grant in any document", async () => {
    const { area, token, grant } = await dropLink();
    for (const name of ["a.txt", "b.txt"]) {
      const { key } = await put(grant);
      expect((await add(token, grant, key, name)).errors).toBeUndefined();
    }
    const owner = area.workspace.owner.principal.accountId;
    const drops = (await storedNotices(owner)).filter(
      (notice) => notice["type"] === "drop",
    );
    expect(drops).toHaveLength(1);
    const documents = await everyDocument(area.workspace.id);
    expect(documents).not.toContain(token);
    expect(documents).not.toContain(grant);
    expect(documents).toContain("LINK");
  });
});
