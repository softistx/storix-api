import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compose, dir } from "./stack.harness";

// The owner's rule of 2026-11-18 (the host capped the VPS CPU): every container is capped,
// and a healthcheck is cheap and rare. Both compose files are held to it.
const localText = readFileSync(join(dir, "..", "docker-compose.yml"), "utf8");
const local = Bun.YAML.parse(localText) as Pick<typeof compose, "services">;
const seconds = (d: string) => {
  const m = /^(\d+)(ms|s|m|h)$/.exec(d);
  if (!m) throw new Error(`unreadable duration ${d}`);
  const n = Number(m[1]);
  return m[2] === "ms" ? n / 1000 : n * { s: 1, m: 60, h: 3600 }[m[2] as "s"];
};

describe.each([
  ["deploy/docker-compose.yaml", compose.services],
  ["docker-compose.yml", local.services],
])("%s resources and healthchecks", (_file, services) => {
  test("every service has cpu and memory limits", () => {
    for (const [name, service] of Object.entries(services)) {
      const limits = service.deploy?.resources?.limits;
      expect(Number(limits?.cpus), `${name} cpus`).toBeGreaterThan(0);
      expect(Number(limits?.cpus), `${name} cpus`).toBeLessThanOrEqual(1);
      expect(limits?.memory, `${name} memory`).toMatch(/^\d+[MG]$/);
    }
  });

  test("a healthcheck runs every 30 s or more, and never spawns mongosh or bun", () => {
    for (const [name, service] of Object.entries(services)) {
      const hc = service.healthcheck;
      if (!hc) continue;
      expect(
        seconds(hc.interval ?? "30s"),
        `${name} interval`,
      ).toBeGreaterThanOrEqual(30);
      if (hc.start_interval)
        expect(
          seconds(hc.start_interval),
          `${name} start_interval`,
        ).toBeGreaterThanOrEqual(1);
      const test = JSON.stringify(hc.test);
      expect(test, name).not.toMatch(/mongosh|\bbun\b|\bnode\b/);
    }
  });
});

describe("limits sized to real use", () => {
  const limit = (name: string) =>
    compose.services[name]?.deploy?.resources?.limits;
  test("the data services, the API, the worker and the UI get the sized caps", () => {
    expect(limit("mongo")).toEqual({ cpus: "1.0", memory: "1G" });
    expect(limit("redis")).toEqual({ cpus: "0.25", memory: "256M" });
    expect(limit("seaweedfs")).toEqual({ cpus: "0.5", memory: "512M" });
    expect(limit("worker")).toEqual({ cpus: "0.5", memory: "512M" });
    expect(limit("api")).toEqual({ cpus: "1.0", memory: "1G" });
    expect(limit("ui")).toEqual({ cpus: "0.5", memory: "512M" });
    expect(limit("backup")).toEqual({ cpus: "0.5", memory: "512M" });
    expect(limit("local-backup")).toEqual({ cpus: "0.5", memory: "512M" });
  });

  test("mongo is probed by a bash TCP check; mongo-init initiates the replica set and waits for the primary", () => {
    expect(
      JSON.stringify(compose.services["mongo"]?.healthcheck?.test),
    ).toContain("/dev/tcp/127.0.0.1/27017");
    const init = JSON.stringify(compose.services["mongo-init"]?.command);
    expect(init).toContain("replSetInitiate");
    expect(init).toContain("isWritablePrimary");
  });

  test("seaweedfs is probed with wget, the files bucket is created by s3-init and the app identity is limited to it", () => {
    expect(compose.services["seaweedfs"]?.healthcheck?.test).toContain("wget");
    expect(JSON.stringify(compose.services["s3-init"]?.command)).toContain(
      "mc mb --ignore-existing",
    );
    const entry = JSON.stringify(compose.services["seaweedfs"]?.entrypoint);
    expect(entry).toContain("Read:$$BUCKET");
    expect(entry).not.toMatch(/Admin.*Read:\$\$BUCKET.*Admin/);
    for (const name of ["api", "worker", "jobs", "migrate"])
      expect(
        compose.services[name]?.environment?.["S3_ENDPOINT"],
        name,
      ).toContain("storix-seaweedfs:8333");
  });

  test("jobs and the worker report a heartbeat, not a process check", () => {
    expect(
      JSON.stringify(compose.services["jobs"]?.healthcheck?.test),
    ).toContain("/tmp/jobs-alive");
    expect(
      JSON.stringify(compose.services["worker"]?.healthcheck?.test),
    ).toContain("/tmp/worker-alive");
  });

  test("redis and the UI use redis-cli and wget, the API a bash socket", () => {
    expect(
      JSON.stringify(compose.services["redis"]?.healthcheck?.test),
    ).toContain("redis-cli ping");
    expect(compose.services["ui"]?.healthcheck?.test).toContain("wget");
    expect(
      JSON.stringify(compose.services["api"]?.healthcheck?.test),
    ).toContain("/dev/tcp/127.0.0.1/3000");
  });
});

describe("boots get room", () => {
  test("the API, the worker and the UI have a 120 s start_period", () => {
    for (const name of ["api", "worker", "ui"])
      expect(compose.services[name]?.healthcheck?.start_period, name).toBe(
        "120s",
      );
  });
});
