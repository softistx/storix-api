import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The image holds dist/ and no node_modules: the entry is bundled as the build
// does it and run from a folder where nothing can be resolved.
let out: string;

beforeAll(async () => {
  out = await mkdtemp(join(tmpdir(), "backup-bundle-"));
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "..", "scripts", "local-backup.ts")],
    target: "bun",
    outdir: out,
  });
  expect(built.success).toBe(true);
}, 60_000);
afterAll(() => rm(out, { recursive: true, force: true }));

async function run(...args: string[]) {
  const child = Bun.spawn(
    [process.execPath, "--no-install", "local-backup.js", ...args],
    { cwd: out, env: {}, stdout: "pipe", stderr: "pipe" },
  );
  const [said, complained, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { said, complained, code };
}

describe("the bundled backup job", () => {
  test("runs alone: the usage, then a context it refuses", async () => {
    const usage = await run();
    expect(usage.complained).toStartWith("usage:");
    expect(usage.code).toBe(2);
    const refused = await run("backup");
    expect(JSON.parse(refused.said)).toMatchObject({
      command: "backup",
      ok: false,
    });
    expect(refused.code).toBe(1);
  }, 30_000);
});
