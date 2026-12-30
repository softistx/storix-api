import { beforeAll, describe, expect, test } from "bun:test";
import { clientsWorld } from "../../../test/client-apps.harness";
import { ADD, COPY, type FileView } from "../../../test/files.harness";
import { setup } from "../../../test/nodes.harness";
import {
  blobOf,
  eventsOf,
  infectedBody,
  SIGNATURE,
  scanFakes,
} from "../../../test/scan.harness";
import { SHARE } from "../../../test/shares.harness";
import {
  ADD_VERSION,
  LIST,
  RESTORE,
  type VersionView,
} from "../../../test/versions.harness";

// `PUT /media/<kind>` with a scanner, and who may then read what was stored.
const scan = scanFakes();
const files = clientsWorld({ scanner: scan.scanner, scans: scan.queue });
let s: Awaited<ReturnType<typeof setup>>;
let rootId: string;
beforeAll(async () => {
  s = await setup(files.ctx.w);
  rootId = (await s.owner.root()).id;
});

const owner = () => s.workspace.owner;
const ws = () => s.workspace.id;

async function put(body: string, kind = "files", type = "text/plain") {
  const res = await files.call(owner(), ws(), `/media/${kind}`, {
    method: "PUT",
    body,
    headers: { "content-type": type },
  });
  const text = await res.text();
  const json = JSON.parse(text) as {
    key?: string;
    scan?: string;
    errors?: { extensions: { code: string } }[];
  };
  return {
    status: res.status,
    text,
    key: json.key ?? "",
    scan: json.scan,
    code: json.errors?.[0]?.extensions.code,
    retryAfter: res.headers.get("retry-after"),
  };
}

const send = (query: string, variables: Record<string, unknown>) =>
  files.ctx.w.send(owner(), query, { workspace: ws(), variables });

async function record(key: string, name: string): Promise<FileView> {
  const added = await send(ADD, { input: { key, name, parentId: rootId } });
  expect(added.errors).toBeUndefined();
  return added.data?.["addFile"] as FileView;
}

// A member the file is shared with: what they may not read, they could otherwise.
async function reader(fileId: string) {
  const { user, memberId } = await files.ctx.w.join(s.workspace, "MEMBER");
  const principal = { type: "MEMBER", id: memberId };
  const shared = await send(SHARE, { id: fileId, principal, role: "VIEWER" });
  expect(shared.errors).toBeUndefined();
  return user;
}

const read = async (user: ReturnType<typeof owner>, key: string) =>
  (await files.call(user, ws(), `/media/files/${key}`)).status;

describe("PUT /media/files with a scanner", () => {
  test("a clean file is marked, recorded on the blob and on a copy", async () => {
    scan.answer("clean");
    const up = await put("clean content");
    expect([up.status, up.scan]).toEqual([200, "clean"]);
    const file = await record(up.key, "clean.txt");
    expect((await blobOf(ws(), up.key))?.scan).toBe("CLEAN");
    const folder = await s.owner.folder(rootId, "copies");
    const copied = await send(COPY, { ids: [file.id], parentId: folder.id });
    expect(copied.errors).toBeUndefined();
    const listed = await send(
      "query($id: ID!) { nodes(parentId: $id) { nodes { ... on File { scan } } } }",
      { id: folder.id },
    );
    expect(listed.data?.["nodes"].nodes).toEqual([{ scan: "CLEAN" }]);
  });

  test("an unscannable file is accepted and marked", async () => {
    scan.answer("unscannable");
    const up = await put("locked archive");
    expect([up.status, up.scan]).toEqual([200, "unscannable"]);
    await record(up.key, "locked.zip");
    expect((await blobOf(ws(), up.key))?.scan).toBe("UNSCANNABLE");
    expect(await read(owner(), up.key)).toBe(200);
  });

  test("an infected file is refused, not kept, and audited without its key", async () => {
    scan.answer("infected");
    const up = await put(infectedBody());
    expect([up.status, up.code]).toEqual([422, "storage.errors.infected"]);
    expect(up.text).not.toContain(SIGNATURE);
    const [event, ...more] = await eventsOf(ws());
    expect(more).toEqual([]);
    expect(event).toMatchObject({
      action: "file.upload-infected",
      actor: { type: "MEMBER" },
      target: { type: "WORKSPACE", id: ws() },
      meta: { signature: SIGNATURE },
    });
  });

  test("with the scanner down, a member's upload is PENDING, queued, and theirs alone", async () => {
    scan.answer("down");
    const up = await put("not checked yet");
    expect([up.status, up.scan]).toEqual([200, "pending"]);
    const file = await record(up.key, "pending.txt");
    expect((await blobOf(ws(), up.key))?.scan).toBe("PENDING");
    expect(scan.jobs).toContainEqual({ workspaceId: ws(), key: up.key });
    expect(await read(owner(), up.key)).toBe(200);
    const user = await reader(file.id);
    expect(await read(user, up.key)).toBe(404);
    const seen = await send(
      "query($id: ID!) { node(id: $id) { ... on File { scan } } }",
      {
        id: file.id,
      },
    );
    expect(seen.data?.["node"]).toEqual({ scan: "PENDING" });
  });

  test("a client app is refused while the scanner is down", async () => {
    scan.answer("down");
    const app = await files.bind(s.workspace);
    const res = await files.machine(app.clientId, ws(), "/media/files", {
      method: "PUT",
      body: "from an app",
      headers: { "content-type": "text/plain" },
    });
    const body = (await res.json()) as {
      errors: { extensions: { code: string } }[];
    };
    expect([res.status, body.errors[0]?.extensions.code]).toEqual([
      503,
      "storage.errors.scan-unavailable",
    ]);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  test("a clean version and a restored clean version make the file readable to others", async () => {
    scan.answer("down");
    const first = await put("first, unchecked");
    const file = await record(first.key, "versions.txt");
    const user = await reader(file.id);
    expect(await read(user, first.key)).toBe(404);
    scan.answer("clean");
    const second = await put("second, checked");
    await send(ADD_VERSION, { fileId: file.id, key: second.key });
    expect(await read(user, second.key)).toBe(200);
    expect(await read(user, first.key)).toBe(404);
    const listed = await send(LIST, { id: file.id });
    const versions = listed.data?.["node"].versions as VersionView[];
    const old = versions.find((v) => v.key === second.key);
    scan.answer("down");
    const third = await put("third, unchecked");
    await send(ADD_VERSION, { fileId: file.id, key: third.key });
    expect(await read(user, third.key)).toBe(404);
    await send(RESTORE, { fileId: file.id, versionId: old?.id });
    expect(await read(user, second.key)).toBe(200);
  });
});

describe("pictures with a scanner", () => {
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAb0lEQVR4nO3PAQkAAAyEwO9feoshgnABdLep8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3IPanc8OLDQitxAAAAAElFTkSuQmCC",
    "base64",
  );
  const picture = (kind: string) =>
    files.call(owner(), ws(), `/media/${kind}`, {
      method: "PUT",
      body: PNG,
      headers: { "content-type": "image/png" },
    });

  test("while the scanner is down, a re-encoded avatar is accepted and a logo refused", async () => {
    scan.answer("down");
    expect((await picture("avatars")).status).toBe(200);
    expect((await picture("logos")).status).toBe(503);
  });

  test("an infected picture is refused on both", async () => {
    scan.answer("infected");
    expect((await picture("avatars")).status).toBe(422);
    expect((await picture("logos")).status).toBe(422);
  });
});
