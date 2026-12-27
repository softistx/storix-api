import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GiB } from "./constants";
import { assertRestoreDatabase, prepareDestination } from "./destination";
import { assertFreeSpace, freeBytes } from "./disk";
import { redact, safeError } from "./errors";
import { reportPart } from "./report";

let root: string;
let backups: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "backup-safety-"));
  backups = join(root, "backups");
  await mkdir(backups);
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe("the disk floor", () => {
  test("refuses under 5 GiB free", async () => {
    await expect(assertFreeSpace(["/a"], async () => 4 * GiB)).rejects.toThrow(
      "4.0 GiB left, 5 GiB needed",
    );
    await assertFreeSpace(["/a"], async () => 5 * GiB);
  });

  test("measures a folder that does not exist yet", async () => {
    expect(await freeBytes(join(root, "not", "there"))).toBeGreaterThan(0);
  });
});

describe("a folder to restore files into", () => {
  test("is never among the backups, by name or by link", async () => {
    for (const path of [backups, join(backups, "restored")]) {
      await expect(prepareDestination(path, backups)).rejects.toThrow(
        "cannot be inside",
      );
    }
    const link = join(root, "link");
    await symlink(backups, link);
    await expect(prepareDestination(link, backups)).rejects.toThrow(
      "cannot be inside",
    );
  });

  test("must be empty", async () => {
    const taken = join(root, "taken");
    await mkdir(taken);
    await writeFile(join(taken, "a"), "a");
    await expect(prepareDestination(taken, backups)).rejects.toThrow(
      "is not empty",
    );
    const fresh = join(root, "fresh");
    expect(await prepareDestination(fresh, backups)).toBe(fresh);
  });
});

describe("a database to restore into", () => {
  const env = {
    MONGO_CORE_DATABASE: "storix_core",
    MONGO_WORKSPACE_PREFIX: "storix_ws_",
  };

  test.each([
    "storix_core",
    "STORIX_CORE",
    "storix_ws_0123456789abcdef01234567",
    "storix_ws_copy",
    "admin",
    "local",
    "config",
  ])("is never a live name: %s", (into) => {
    expect(() => assertRestoreDatabase(into, [], env)).toThrow(
      "restore into another one",
    );
  });

  test("is a new one", () => {
    expect(() => assertRestoreDatabase("a/b", [], env)).toThrow(
      "not a database name",
    );
    expect(() => assertRestoreDatabase("Copy", ["copy"], env)).toThrow(
      "already exists",
    );
    expect(() => assertRestoreDatabase("copy", ["other"], env)).not.toThrow();
  });
});

describe("what a failure prints", () => {
  test("holds no URL, address or host", () => {
    const said = redact(
      "mongodb://user:secret@db.internal:27017/x getaddrinfo ENOTFOUND db.internal 10.0.0.1:8333 seaweed:8333",
    );
    expect(said).not.toMatch(/secret|internal|10\.0|seaweed/);
  });

  test("keeps the code and is cut short", () => {
    const error = Object.assign(new Error("x".repeat(900)), { code: "E" });
    expect(safeError(error)).toStartWith("E: x");
    expect(safeError(error)).toHaveLength(500);
  });

  test("one part's failure is its own line", async () => {
    const lines: string[] = [];
    const ok = await reportPart(
      (line) => lines.push(line),
      "backup",
      "core",
      () => Promise.reject(new Error("redis://:pw@host:6379 refused")),
    );
    expect(ok).toBe(false);
    expect(JSON.parse(lines[0] ?? "")).toEqual({
      command: "backup",
      part: "core",
      ok: false,
      error: "<url> refused",
    });
  });
});
