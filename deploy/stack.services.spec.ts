import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { apiEnv, compose, composeText, dir, v } from "./stack.harness";

describe("docker-compose.yaml services", () => {
  // Without it `bun build` roots the output higher as soon as a native asset is
  // copied, and dist/server.js and dist/scripts/* are not where they are run.
  test("the bundle is rooted at src, where the image and migrate look for it", () => {
    const pkg = readFileSync(join(dir, "..", "package.json"), "utf8");
    expect(pkg).toContain("--root src --target=bun");
    expect(pkg).toContain("--outdir=dist");
  });

  test("the stack is mongo, redis, seaweedfs, their init one-shots, api, worker, jobs, migrate, local-backup and the opt-in backup and ui", () => {
    expect(Object.keys(compose.services).sort()).toEqual([
      "api",
      "backup",
      "jobs",
      "local-backup",
      "migrate",
      "mongo",
      "mongo-init",
      "redis",
      "s3-init",
      "seaweedfs",
      "ui",
      "worker",
    ]);
    expect(compose.services["ui"]?.profiles).toEqual(["ui"]);
    expect(compose.services["migrate"]?.profiles).toEqual(["ops"]);
  });

  test("local-backup is a capped one-shot of the ops profile that starts nothing else, keeps to its own variables and writes to its own volume", () => {
    const job = compose.services["local-backup"];
    expect(job?.profiles).toEqual(["ops"]);
    expect(job?.depends_on).toBeUndefined();
    expect(job?.healthcheck).toBeUndefined();
    expect(job?.secrets).toBeUndefined();
    expect(job?.image).toBe(compose.services["api"]?.image);
    expect(job?.command).toEqual([
      "bun",
      "--no-install",
      "dist/scripts/local-backup.js",
      "backup",
    ]);
    const env = job?.environment ?? {};
    expect(Object.keys(env).sort()).toEqual([
      "BACKUP_KEY_FILE",
      "BACKUP_PATH",
      "MONGO_CORE_DATABASE",
      "MONGO_URI",
      "MONGO_WORKSPACE_PREFIX",
      "S3_ACCESS_KEY",
      "S3_BUCKET",
      "S3_ENDPOINT",
      "S3_REGION",
      "S3_SECRET_KEY",
    ]);
    for (const [key, value] of Object.entries(env))
      if (key in apiEnv) expect(value, key).toBe(apiEnv[key] as string);
    expect(job?.volumes as unknown).toEqual([
      `${v("LOCAL_BACKUP_DIR:-local-backup-data")}:/backups`,
      `${v("LOCAL_BACKUP_KEY_PATH:-/dev/null")}:/run/secrets/local-backup.key:ro`,
    ]);
    // A plain deploy needs none of its variables.
    expect(composeText).not.toMatch(/\$\{LOCAL_BACKUP_\w+:\?/);
  });

  test("migrate runs db:sync then db:migrate from the bundled scripts, and the worker and jobs wait for it only when it runs", () => {
    const command = JSON.stringify(compose.services["migrate"]?.command);
    expect(command.indexOf("dist/scripts/db-sync.js")).toBeGreaterThan(-1);
    expect(command.indexOf("dist/scripts/db-migrate.js")).toBeGreaterThan(
      command.indexOf("dist/scripts/db-sync.js"),
    );
    for (const name of ["worker", "jobs"]) {
      const dep = compose.services[name]?.depends_on?.["migrate"] as
        | { condition: string; required?: boolean }
        | undefined;
      expect(dep?.condition, name).toBe("service_completed_successfully");
      expect(dep?.required, name).toBe(false);
    }
  });

  test("the worker runs dist/worker.js and the jobs service the scheduler, both from the API's image", () => {
    expect(compose.services["worker"]?.command).toEqual([
      "bun",
      "--no-install",
      "dist/worker.js",
    ]);
    expect(compose.services["jobs"]?.entrypoint).toEqual([
      "bash",
      "/jobs/jobs-loop",
    ]);
    for (const name of ["worker", "jobs", "migrate"])
      expect(compose.services[name]?.image, name).toBe(
        compose.services["api"]?.image,
      );
  });

  test("the long-running bun and mongo services run under an init that reaps zombies", () => {
    for (const name of [
      "api",
      "worker",
      "jobs",
      "mongo",
      "backup",
      "local-backup",
    ])
      expect(compose.services[name]?.init).toBe(true);
  });

  test("the backup service is opt-in: profile backup, the only service that reads BACKUP_S3_*, never required by compose itself", () => {
    expect(compose.services["backup"]?.profiles).toEqual(["backup"]);
    for (const [name, service] of Object.entries(compose.services))
      if (name !== "backup")
        expect(JSON.stringify(service)).not.toContain("BACKUP_S3");
    // Compose interpolates disabled profiles too: a `:?` here would block a stack without the backup.
    expect(composeText).not.toMatch(
      /\$\{(BACKUP_S3_\w+|MONGO_BACKUP_PASSWORD):\?\}/,
    );
    // mongo-init creates the backup user only when a password is given.
    expect(
      compose.services["mongo-init"]?.environment?.["BACKUP_PASSWORD"],
    ).toBe(v("MONGO_BACKUP_PASSWORD:-"));
    expect(JSON.stringify(compose.services["mongo-init"]?.command)).toContain(
      "if (process.env.BACKUP_PASSWORD)",
    );
  });
});
