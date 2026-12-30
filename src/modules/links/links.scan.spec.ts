import { describe, expect, test } from "bun:test";
import { codeOf } from "../../../test/links.harness";
import {
  LINK_NODES,
  SHARE_LINK,
  visitorWorld,
} from "../../../test/links.visitor.harness";
import {
  eventsOf,
  infectedBody,
  SIGNATURE,
  scanFakes,
} from "../../../test/scan.harness";

// Share and drop links with a scanner.
const scan = scanFakes();
const world = visitorWorld({ scanner: scan.scanner, scans: scan.queue });

const DROP =
  "mutation($token: String!, $key: String!, $name: String!) { addDroppedFile(token: $token, key: $key, name: $name) { name } }";

async function drop() {
  const area = await world.area();
  const { token } = await area.create(area.owner, { mode: "DROP" });
  return { area, token, grant: await world.open(token) };
}

async function put(grant: string, body = "dropped") {
  const res = await world.media("", grant, {
    method: "PUT",
    body,
    headers: { "content-type": "text/plain" },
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
  };
}

const names = async (grant: string, token: string) => {
  const r = await world.ask(LINK_NODES, { token }, grant);
  expect(r.errors).toBeUndefined();
  const data = r.data as unknown as {
    linkNodes: { nodes: { name: string }[] };
  };
  return data.linkNodes.nodes.map((n) => n.name);
};

describe("PUT /link-media/files with a scanner", () => {
  test("clean and unscannable files are accepted and recorded", async () => {
    const { token, grant } = await drop();
    for (const outcome of ["clean", "unscannable"] as const) {
      scan.answer(outcome);
      const up = await put(grant);
      expect([up.status, up.scan]).toEqual([200, outcome]);
      const args = { token, key: up.key, name: `${outcome}.txt` };
      expect((await world.ask(DROP, args, grant)).errors).toBeUndefined();
    }
  });

  test("an infected file is refused and audited as the link's", async () => {
    const { area, grant } = await drop();
    scan.answer("infected");
    const up = await put(grant, infectedBody());
    expect([up.status, up.code]).toEqual([422, "storage.errors.infected"]);
    expect(up.text).not.toContain(SIGNATURE);
    const events = await eventsOf(area.workspace.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "file.upload-infected",
      actor: { type: "LINK" },
      target: { type: "FOLDER", id: area.folder.id },
    });
  });

  test("with the scanner down nothing is accepted without an account", async () => {
    const { grant } = await drop();
    scan.answer("down");
    const up = await put(grant);
    expect([up.status, up.code]).toEqual([
      503,
      "storage.errors.scan-unavailable",
    ]);
  });
});

describe("what a view link shows", () => {
  async function shared() {
    const area = await world.area();
    scan.answer("clean");
    const clean = await world.file(area, area.folder.id, "clean.txt", "clean");
    scan.answer("down");
    const held = await world.file(area, area.folder.id, "held.txt", "held");
    const { token } = await area.create(area.owner);
    return { area, clean, held, token, grant: await world.open(token) };
  }

  test("a pending file is neither listed nor read", async () => {
    const { clean, held, token, grant } = await shared();
    expect(await names(grant, token)).toEqual(["clean.txt"]);
    expect((await world.media(clean.key, grant)).status).toBe(200);
    expect((await world.media(held.key, grant)).status).toBe(404);
  });

  test("a link to a blocked file answers as not found", async () => {
    const { area, held } = await shared();
    const { token } = await area.create(area.owner, { nodeId: held.id });
    const answer = await world.ask(SHARE_LINK, { token });
    expect(codeOf(answer)).toBe("links.errors.not-found");
  });
});
