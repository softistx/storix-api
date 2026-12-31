import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dir } from "./stack.harness";

describe("Dockerfile", () => {
  const dockerfile = readFileSync(join(dir, "..", "Dockerfile"), "utf8");

  test("Bun is pinned to the version CI uses", () => {
    const ci = readFileSync(
      join(dir, "..", ".github", "workflows", "ci.yml"),
      "utf8",
    );
    const bun = /bun-version:\s*(\S+)/.exec(ci)?.[1];
    expect(bun).toBeDefined();
    expect(dockerfile).toContain(`FROM oven/bun:${bun} AS build`);
    expect(dockerfile).toContain(`FROM oven/bun:${bun}-slim`);
  });

  test("the image holds dist only, runs as bun and starts the server", () => {
    expect(dockerfile).toContain("COPY --from=build /app/dist ./dist");
    expect(dockerfile).toContain("USER bun");
    expect(dockerfile).toContain(
      "chown bun:bun /backups && chmod 700 /backups",
    );
    expect(dockerfile).toContain(
      'CMD ["bun", "--no-install", "dist/server.js"]',
    );
  });

  test("the build bundles the server, the worker and the scripts the stack runs", () => {
    const pkg = JSON.parse(
      readFileSync(join(dir, "..", "package.json"), "utf8"),
    );
    for (const entry of [
      "src/server.ts",
      "src/worker.ts",
      "src/scripts/db-sync.ts",
      "src/scripts/db-migrate.ts",
      "src/scripts/storage-sweep.ts",
      "src/scripts/retention.ts",
      "src/scripts/quota-reconcile.ts",
      "src/scripts/local-backup.ts",
    ])
      expect(pkg.scripts.build, entry).toContain(entry);
    expect(pkg.scripts.build).toContain("--outdir=dist");
  });

  test("every script the jobs loop and migrate run is one the build bundles", () => {
    const loop = readFileSync(join(dir, "jobs", "jobs-loop"), "utf8");
    const pkg = JSON.parse(
      readFileSync(join(dir, "..", "package.json"), "utf8"),
    );
    for (const name of ["storage-sweep", "retention", "quota-reconcile"]) {
      expect(loop).toContain(name);
      expect(pkg.scripts.build).toContain(`src/scripts/${name}.ts`);
    }
  });
});

describe("ci.yml", () => {
  const ci = readFileSync(
    join(dir, "..", ".github", "workflows", "ci.yml"),
    "utf8",
  );

  test("stays one job", () => {
    const jobs = ci.slice(ci.indexOf("\njobs:"));
    expect(jobs.match(/^ {2}[a-z][\w-]*:\s*$/gm)).toEqual(["  verify:"]);
  });
});
