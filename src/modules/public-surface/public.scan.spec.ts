import { describe, expect, test } from "bun:test";
import { store } from "@/config/tenancy";
import { filesMongo } from "@/modules/files/public";
import { publicWorld } from "../../../test/public.harness";
import {
  blobOf,
  eventsOf,
  infectedBody,
  SIGNATURE,
  scanFakes,
} from "../../../test/scan.harness";

// The public surface with a scanner.
const scan = scanFakes();
const world = publicWorld({ scanner: scan.scanner, scans: scan.queue });

async function tokens() {
  const app = await world.app();
  const read = await world.token(app);
  const write = await world.token(app, { mode: "UPLOAD" });
  return { app, read, write, workspaceId: app.workspace.id };
}

// What a later verdict leaves on a stored file's blob.
async function mark(
  workspaceId: string,
  key: string,
  scanned: "PENDING" | "INFECTED",
) {
  const mongo = filesMongo(await store.databaseOf(workspaceId));
  await mongo.db.blobs.raw.updateOne({ key }, { $set: { scan: scanned } });
}

const codeOf = async (res: Response) =>
  ((await res.json()) as { errors: { extensions: { code: string } }[] })
    .errors[0]?.extensions.code;

describe("PUT /public/media/files with a scanner", () => {
  test("clean and unscannable files are accepted and recorded", async () => {
    const { write, workspaceId } = await tokens();
    for (const outcome of ["clean", "unscannable"] as const) {
      scan.answer(outcome);
      const res = await world.upload(write, outcome);
      const body = (await res.json()) as { key: string; scan: string };
      expect([res.status, body.scan]).toEqual([200, outcome]);
      const args = { key: body.key, name: `${outcome}.txt` };
      const added = await world.call(write, "publicAddFile", args);
      expect(added.data?.["publicAddFile"].scan).toBe(outcome.toUpperCase());
      expect((await blobOf(workspaceId, body.key))?.scan).toBe(
        outcome.toUpperCase() as "CLEAN",
      );
    }
  });

  test("an infected file is refused, without its signature", async () => {
    const { write, workspaceId } = await tokens();
    scan.answer("infected");
    const res = await world.upload(write, infectedBody());
    const text = await res.text();
    expect(res.status).toBe(422);
    expect(text).toContain("storage.errors.infected");
    expect(text).not.toContain(SIGNATURE);
    const events = await eventsOf(workspaceId);
    expect(events.map((e) => e.action)).toContain("file.upload-infected");
  });

  test("with the scanner down nothing is accepted", async () => {
    const { write } = await tokens();
    scan.answer("down");
    const res = await world.upload(write, "x");
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect(await codeOf(res)).toBe("storage.errors.scan-unavailable");
  });
});

describe("what a token reads", () => {
  test("a pending or infected file is neither listed, found nor read", async () => {
    const { read, write, workspaceId } = await tokens();
    scan.answer("clean");
    await world.add(write, "ok.txt");
    const held = await world.add(write, "held.txt");
    const bad = await world.add(write, "bad.txt");
    await mark(workspaceId, held.key, "PENDING");
    await mark(workspaceId, bad.key, "INFECTED");

    const listed = await world.call(read, "publicNodes");
    expect(
      listed.data?.["publicNodes"].nodes.map((n: { name: string }) => n.name),
    ).toEqual(["ok.txt"]);
    for (const file of [held, bad]) {
      expect((await world.read(read, file.key)).status).toBe(404);
      const path = await world.call(read, "publicNodePath", {
        nodeId: file.id,
      });
      expect(JSON.stringify(path.data)).not.toMatch(/held|bad/);
    }
    const found = await world.call(read, "publicSearch", { query: "txt" });
    expect(JSON.stringify(found.data)).not.toMatch(/held|bad/);
  });
});
