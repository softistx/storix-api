import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keptPlan, restoreWidgetFiles, saveWidgetFiles } from "./widget-keep";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

describe("keptPlan", () => {
  const plan = (name: string, days: number, built: string[] = []) =>
    keptPlan({ saved: [{ name, mtimeMs: now - days * DAY }], built, now });

  test("restores a recent hashed file the new build lacks", () => {
    for (const name of ["widget.a1b2.js", "chunk.c3d4.js"])
      expect(plan(name, 13)).toEqual({ restore: [name], drop: [] });
  });

  test("leaves the new build's own file", () => {
    expect(plan("chunk.c3d4.js", 1, ["chunk.c3d4.js"])).toEqual({
      restore: [],
      drop: [],
    });
  });

  test("drops one older than 14 days", () => {
    expect(plan("chunk.c3d4.js", 15)).toEqual({
      restore: [],
      drop: ["chunk.c3d4.js"],
    });
  });

  test("never touches an un-hashed file", () => {
    for (const name of ["loader.js", "manifest.json", "index.js", "widget.js"])
      expect(plan(name, 1)).toEqual({ restore: [], drop: [] });
  });
});

describe("the files across builds", () => {
  let base: string;
  let dist: string;
  let kept: string;

  const write = (name: string, body: string, days = 0) => {
    writeFileSync(join(dist, name), body);
    const at = new Date(now - days * DAY);
    utimesSync(join(dist, name), at, at);
  };
  /** As the widget's build does: `dist` deleted, then written again. */
  const rebuild = (files: Record<string, string>) => {
    rmSync(dist, { recursive: true, force: true });
    mkdirSync(dist);
    for (const [name, body] of Object.entries(files)) write(name, body);
  };

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), "storix-kept-"));
    dist = join(base, "dist");
    kept = join(base, "kept");
    mkdirSync(dist);
    write("loader.js", "old loader");
    write("widget.old1.js", "old bundle", 3);
    write("chunk.same.js", "old copy", 3);
    write("chunk.ancient.js", "ancient", 20);
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  test("puts the earlier hashed files back with their mtime; the new ones win", async () => {
    await saveWidgetFiles(dist, kept);
    rebuild({ "widget.new2.js": "new bundle", "chunk.same.js": "new copy" });

    expect(await restoreWidgetFiles(dist, kept, now)).toEqual({
      restored: 1,
      dropped: 1,
    });
    expect(readdirSync(dist).sort()).toEqual([
      "chunk.same.js",
      "widget.new2.js",
      "widget.old1.js",
    ]);
    expect(readFileSync(join(dist, "chunk.same.js"), "utf8")).toBe("new copy");
    const age = now - statSync(join(dist, "widget.old1.js")).mtimeMs;
    expect(Math.round(age / DAY)).toBe(3);
  });

  test("a failed build loses nothing for the next deploy", async () => {
    await saveWidgetFiles(dist, kept);
    rmSync(dist, { recursive: true, force: true }); // the build fails here

    await saveWidgetFiles(dist, kept);
    rebuild({ "widget.new3.js": "newer bundle" });
    await restoreWidgetFiles(dist, kept, now);

    expect(readdirSync(dist).sort()).toEqual([
      "chunk.same.js",
      "widget.new3.js",
      "widget.old1.js",
    ]);
  });
});
