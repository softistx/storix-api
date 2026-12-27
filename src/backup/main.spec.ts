import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyFile } from "@softistx/mongo-backup";
import { startTestS3, type TestS3 } from "@softistx/s3/testing";
import { MongoClient } from "mongodb";
import { openBucket } from "../core/storage/storage.bucket";
import { GiB } from "./constants";
import { main } from "./main";

// The job run whole, on the specs' MongoDB (a replica set) and a test bucket,
// with names of its own: other specs' databases stay out of it.
const CORE = "bkspec_core";
const PREFIX = "bkspec_ws_";
const first = "0123456789abcdef01234567";
const later = "89abcdef0123456789abcdef";
const foreign = [`${PREFIX}restored`, `${PREFIX}${first}_copy`];

let s3: TestS3;
let client: MongoClient;
let root: string;
let source: Record<string, string>;

interface Line {
  part: string;
  ok: boolean;
  [detail: string]: unknown;
}

async function run(args: string[], extra: Record<string, string> = {}) {
  const lines: Line[] = [];
  const code = await main(
    args,
    { ...source, ...extra },
    {
      print: (line) => lines.push(JSON.parse(line)),
      free: async () => 100 * GiB,
    },
  );
  return { code, lines, parts: lines.map(({ part, ok }) => [part, ok]) };
}

const docs = (database: string) =>
  client
    .db(database)
    .collection("things")
    .find({}, { projection: { _id: 0 } });

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "backup-main-"));
  await mkdir(join(root, "backups"));
  await generateKeyFile(join(root, "key"));
  s3 = await startTestS3();
  await s3.createBucket("bkspec");
  const uri = Bun.env["MONGO_URI"] ?? "";
  client = new MongoClient(uri);
  for (const database of [CORE, `${PREFIX}${first}`, ...foreign]) {
    await client.db(database).collection("things").insertOne({ n: 1 });
  }
  source = {
    BACKUP_PATH: join(root, "backups"),
    BACKUP_KEY_FILE: join(root, "key"),
    MONGO_URI: uri,
    MONGO_CORE_DATABASE: CORE,
    MONGO_WORKSPACE_PREFIX: PREFIX,
    S3_ENDPOINT: s3.endpoint,
    S3_REGION: s3.region,
    S3_BUCKET: "bkspec",
    S3_ACCESS_KEY: s3.accessKeyId,
    S3_SECRET_KEY: s3.secretAccessKey,
  };
}, 120_000);

afterAll(async () => {
  for (const database of [CORE, `${PREFIX}${first}`, `${PREFIX}${later}`]) {
    await client.db(database).dropDatabase();
  }
  for (const database of [...foreign, "bkcopy_core", "bkcopy_ws"]) {
    await client.db(database).dropDatabase();
  }
  await client.close();
  await s3?.stop();
  await rm(root, { recursive: true, force: true });
}, 120_000);

const all = [
  ["core", true],
  [`workspace:${first}`, true],
  ["files", true],
];

describe("the backup job", () => {
  test("backs up and drills an empty bucket", async () => {
    expect((await run(["backup"])).parts).toEqual(all);
    const drill = await run(["drill"]);
    expect(drill.parts).toEqual(all);
    expect(drill.lines[2]).toMatchObject({ entries: 0 });
    expect(drill.code).toBe(0);
  }, 60_000);

  test("then incrementally, with a file and its sizes", async () => {
    const bucket = openBucket({
      bucket: "bkspec",
      accessKeyId: s3.accessKeyId,
      secretAccessKey: s3.secretAccessKey,
      endpoint: s3.endpoint,
      region: s3.region,
    });
    await bucket.put({ key: "w/files/a" }, Buffer.from("original"));
    await bucket.put({ key: "w/files/a/thumb" }, Buffer.from("small"));
    await client.db(CORE).collection("things").insertOne({ n: 2 });
    const backup = await run(["backup"]);
    expect(backup.parts).toEqual(all);
    expect(backup.lines.map((line) => line["kind"])).toEqual([
      "incremental",
      "incremental",
      "incremental",
    ]);
    const drill = await run(["drill"]);
    expect(drill.parts).toEqual(all);
    expect(drill.lines[0]).toMatchObject({ documents: 2 });
    expect(drill.lines[2]).toMatchObject({ entries: 2 });
  }, 60_000);

  test("restores each kind of part beside the live data", async () => {
    const core = await run(["restore", "core", "bkcopy_core"]);
    expect(core.lines).toMatchObject([{ ok: true, database: "bkcopy_core" }]);
    expect(await docs("bkcopy_core").toArray()).toHaveLength(2);
    await run(["restore", `workspace:${first}`, "bkcopy_ws"]);
    expect(await docs("bkcopy_ws").toArray()).toMatchObject([{ n: 1 }]);
    const folder = join(root, "files-restored");
    const files = await run(["restore", "files", folder]);
    expect(files.code).toBe(0);
    expect(await readFile(join(folder, "w/files/a.blob"), "utf8")).toBe(
      "original",
    );
    expect(await readFile(join(folder, "w/files/a/thumb.blob"), "utf8")).toBe(
      "small",
    );
  }, 60_000);

  test("never restores over a database or among the backups", async () => {
    for (const args of [
      ["restore", "core", CORE],
      ["restore", "core", "bkcopy_core"],
      ["restore", "files", join(root, "backups", "x")],
    ]) {
      const refused = await run(args);
      expect(refused.code).toBe(1);
      expect(refused.lines[0]?.ok).toBe(false);
    }
  });

  test("a drill fails for live data with no backup", async () => {
    await client.db(`${PREFIX}${later}`).collection("things").insertOne({});
    const drill = await run(["drill"]);
    expect(drill.code).toBe(1);
    expect(drill.parts).toEqual([
      ["core", true],
      [`workspace:${first}`, true],
      [`workspace:${later}`, false],
      ["files", true],
    ]);
  }, 60_000);

  test("one part failing leaves the others running", async () => {
    const backup = await run(["backup"], { S3_BUCKET: "no-such-bucket" });
    expect(backup.code).toBe(1);
    expect(backup.parts).toEqual([
      ["core", true],
      [`workspace:${first}`, true],
      [`workspace:${later}`, true],
      ["files", false],
    ]);
  }, 60_000);

  test("starts no part on a nearly full disk", async () => {
    const lines: string[] = [];
    const code = await main(["backup"], source, {
      print: (line) => lines.push(line),
      free: async () => GiB,
    });
    expect(code).toBe(1);
    expect(lines.filter((line) => line.includes("free disk"))).toHaveLength(4);
  });

  test("exits 2 on usage, 1 on a bad context", async () => {
    const complaints: string[] = [];
    const usage = await main([], source, {
      complain: (line) => complaints.push(line),
    });
    expect(usage).toBe(2);
    expect(complaints[0]).toStartWith("usage:");
    const bad = await run(["backup"], { BACKUP_KEY_FILE: join(root, "none") });
    expect(bad.code).toBe(1);
    expect(bad.lines).toHaveLength(1);
  });
});
