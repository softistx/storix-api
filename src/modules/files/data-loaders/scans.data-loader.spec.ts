import { beforeAll, describe, expect, test } from "bun:test";
import { store } from "@/config/tenancy";
import { filesWorld } from "../../../../test/files.harness";
import { scanFakes } from "../../../../test/scan.harness";
import { filesMongo } from "../models";
import { area as areaOf } from "../services/personal.harness";

const scan = scanFakes();
const files = filesWorld({ scanner: scan.scanner, scans: scan.queue });
let a: Awaited<ReturnType<typeof areaOf>>;
beforeAll(async () => {
  a = await areaOf(files);
});

const LISTING = `query($parentId: ID!) { nodes(parentId: $parentId, first: 100) { nodes { name ... on File { scan versions { scan } } } } }`;

interface Listed {
  nodes: {
    nodes: { name: string; scan: string | null; versions: unknown[] }[];
  };
}

describe("File.scan loader", () => {
  test("says each file's and version's verdict, null when never scanned", async () => {
    scan.answer("clean");
    await a.file("clean.txt");
    scan.answer("unscannable");
    await a.file("locked.txt");
    scan.answer("clean");
    const old = await a.file("old.txt");
    const mongo = filesMongo(await store.databaseOf(a.workspace.id));
    await mongo.db.blobs.raw.updateOne(
      { key: old.key },
      { $unset: { scan: "" } },
    );
    const r = await a.send(a.owner, LISTING, { parentId: a.root.id });
    expect(r.errors).toBeUndefined();
    const nodes = (r.data as unknown as Listed).nodes.nodes;
    const seen = new Map(nodes.map((n) => [n.name, n]));
    expect(seen.get("clean.txt")?.scan).toBe("CLEAN");
    expect(seen.get("locked.txt")?.scan).toBe("UNSCANNABLE");
    expect(seen.get("old.txt")?.scan).toBeNull();
    expect(seen.get("clean.txt")?.versions).toEqual([{ scan: "CLEAN" }]);
  });
});
