import { afterAll, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CLAVIX_SECRET_FILES,
  CLAVIX_SECRET_UID,
  CLAVIX_SETTINGS,
} from "./clavix";

const script = join(import.meta.dir, "deploy.ts");
const root = mkdtempSync(join(tmpdir(), "deploy-cli-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

// docker, git and gh stand-ins that record every call: a dry run must call none.
const bin = join(root, "bin");
const calls = join(root, "calls.log");
mkdirSync(bin);
for (const tool of ["docker", "git", "gh", "ssh", "curl"]) {
  const path = join(bin, tool);
  writeFileSync(path, `#!/bin/sh\necho "${tool} $*" >> "${calls}"\nexit 0\n`);
  chmodSync(path, 0o755);
}

async function run(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawn(["bun", script, ...args], {
    env: { PATH: `${bin}:${Bun.env["PATH"]}`, HOME: root, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { code: await proc.exited, out, err };
}

// Stand-ins for the identity secret files. Their owner is whoever runs the
// spec: on a machine whose uid is not 1000 the dry run reports that, and
// nothing else about them.
const secrets = join(root, "clavix");
mkdirSync(secrets);
for (const name of Object.keys(CLAVIX_SECRET_FILES))
  writeFileSync(join(secrets, name), "s".repeat(48), { mode: 0o400 });
const owned = process.getuid?.() === CLAVIX_SECRET_UID;
const stops = (out: string) =>
  (out.split("the real run would stop on:")[1] ?? "")
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.includes("is owned by uid"));

const example = readFileSync(join(import.meta.dir, ".env.example"), "utf8");
const filledFile = join(root, "filled.env");
// The example as it ships: the identity settings commented out.
const plain = example.replace(/=CHANGE_ME/g, "=a1b2c3");
const identity = [
  "CLAVIX_ISSUER=https://id.test",
  "CLAVIX_AUDIENCE=https://app.test/",
  "CLAVIX_SCOPE=app:api",
  "CLAVIX_CLIENT_ID=app",
  "CLAVIX_MACHINE_CLIENT_ID=app-machine",
  `CLAVIX_SECRETS_DIR=${secrets}`,
].join("\n");
const filled = `${plain}\n${identity}\n`;
// The smtp transport (the default), so the dry run needs no bumail key file.
const base = `${filled}\nMAIL_TRANSPORT=smtp\nMAIL_URL=smtp://u:p@bumail:587\n`;
writeFileSync(filledFile, base);
// The api transport: its key file is missing in a checkout.
const apiFile = join(root, "api.env");
writeFileSync(
  apiFile,
  `${filled}\nMAIL_TRANSPORT=api\nMAIL_API_KEY_FILE=./secrets/mail_api_key\n`,
);
// The same file with the opt-in backup settings.
const backupFile = join(root, "backup.env");
writeFileSync(
  backupFile,
  `${base}\nMONGO_BACKUP_PASSWORD=a1b2c3\nBACKUP_S3_ENDPOINT=https://s3.test\nBACKUP_S3_BUCKET=b\nBACKUP_S3_ACCESS_KEY=k\nBACKUP_S3_SECRET_KEY=s\n`,
);
chmodSync(backupFile, 0o644);
// Deliberately world-readable: a real run refuses it, a dry run only reads it.
chmodSync(filledFile, 0o644);

describe("deploy.ts --dry-run", () => {
  test("prints the plan of a complete env file, exits 0, touches no tool", async () => {
    const { code, out } = await run(["--dry-run", "--env", filledFile]);
    expect(stops(out)).toEqual([]);
    expect(code).toBe(owned ? 0 : 1);
    expect(out).toContain("dry run: nothing is pulled, built, started");
    expect(out).toContain("docker network inspect proxy");
    expect(out).toContain("git -C ");
    expect(out).toContain("build");
    expect(out).toContain("--wait --wait-timeout 300");
    expect(out).toContain("--profile ops run --rm migrate");
    if (owned) expect(out).toContain("the real run would go ahead");
    expect(out).toContain("backup off");
    expect(out).not.toContain("--profile backup");
    expect(out).toContain("docker image prune -f");
    expect(out).toContain("docker builder prune -f --filter until=24h");
    expect(out).not.toMatch(/system prune|--volumes/);
    expect(existsSync(calls)).toBe(false);
  });

  test("the api transport needs the key file, which a dry run reports missing", async () => {
    const { code, out } = await run(["--dry-run", "--env", apiFile]);
    expect(code).toBe(1);
    expect(out).toContain("mail_api_key");
  });

  test("without any identity setting no secret file is needed", async () => {
    const env = join(root, "no-identity.env");
    writeFileSync(
      env,
      `${plain}\nMAIL_TRANSPORT=smtp\nMAIL_URL=smtp://u:p@bumail:587\n`,
    );
    const { code, out } = await run(["--dry-run", "--env", env]);
    expect(code).toBe(0);
    expect(out).toContain("the real run would go ahead");
  });

  test("a partial identity set is refused with the missing names", async () => {
    const env = join(root, "partial.env");
    writeFileSync(env, `${plain}\nCLAVIX_ISSUER=https://id.test\n`);
    const { code, out } = await run(["--dry-run", "--env", env]);
    expect(code).toBe(1);
    for (const name of CLAVIX_SETTINGS.slice(1))
      expect(out).toContain(`${name} is required`);
    expect(existsSync(calls)).toBe(false);
  });

  test("a missing identity secret file is reported by name", async () => {
    const env = join(root, "no-secrets.env");
    writeFileSync(env, `${base}\nCLAVIX_SECRETS_DIR=${join(root, "none")}\n`);
    const { code, out } = await run(["--dry-run", "--env", env]);
    expect(code).toBe(1);
    for (const name of Object.keys(CLAVIX_SECRET_FILES))
      expect(out).toContain(`${join(root, "none", name)} is missing`);
    expect(existsSync(calls)).toBe(false);
  });

  test("--backup plans the backup profile and needs the offsite settings", async () => {
    const ok = await run(["--dry-run", "--backup", "--env", backupFile]);
    expect(stops(ok.out)).toEqual([]);
    expect(ok.code).toBe(owned ? 0 : 1);
    expect(ok.out).toContain("--profile backup");
    expect(ok.out).not.toContain("backup off");
    const missing = await run(["--dry-run", "--backup", "--env", filledFile]);
    expect(missing.code).toBe(1);
    expect(missing.out).toContain("BACKUP_S3_ENDPOINT is required");
    expect(missing.out).toContain("MONGO_BACKUP_PASSWORD is required");
    expect(existsSync(calls)).toBe(false);
  });

  test("a backup alert needs the bumail key file, whatever the transport", async () => {
    const env = join(root, "alert.env");
    writeFileSync(
      env,
      `${await Bun.file(backupFile).text()}\nBACKUP_ALERT_TO=ops@x.test\nMAIL_API_KEY_FILE=${join(root, "no_key")}\n`,
    );
    const { code, out } = await run(["--dry-run", "--backup", "--env", env]);
    expect(code).toBe(1);
    expect(out).toContain("no_key is missing");
    // Without --backup there is no alert, so no key to ask for.
    const off = await run(["--dry-run", "--env", env]);
    expect(off.out).not.toContain("no_key");
    expect(existsSync(calls)).toBe(false);
  });

  test("the unfilled example exits 1 and lists what the real run would stop on", async () => {
    const { code, out } = await run([
      "--dry-run",
      "--env",
      join(import.meta.dir, ".env.example"),
    ]);
    expect(code).toBe(1);
    expect(out).toContain("the real run would stop on");
    expect(out).toContain("MONGO_APP_PASSWORD is required");
    expect(out).not.toContain("BACKUP_S3_ENDPOINT");
    expect(existsSync(calls)).toBe(false);
  });

  test("a missing env file is reported, not read", async () => {
    const { code, out } = await run([
      "--dry-run",
      "--env",
      join(root, "absent.env"),
    ]);
    expect(code).toBe(1);
    expect(out).toContain("absent.env is missing");
    expect(existsSync(calls)).toBe(false);
  });

  test("--ui and --no-pull change the plan; --timeout is checked", async () => {
    const ui = await run(["--dry-run", "--ui", "--env", filledFile]);
    expect(ui.out).toContain("--profile ui");
    const skip = await run(["--dry-run", "--no-pull", "--env", filledFile]);
    expect(skip.out).toContain("git pull (--no-pull)");
    expect(skip.out).not.toContain("pull --ff-only");
    const bad = await run(["--dry-run", "--timeout", "abc"]);
    expect(bad.code).toBe(1);
    expect(bad.err).toContain("--timeout is a number of seconds");
    expect(existsSync(calls)).toBe(false);
  });

  test("an unknown flag stops before anything", async () => {
    const { code, err } = await run(["--dry-run", "--seed"]);
    expect(code).toBe(1);
    expect(err).toContain("unknown flag --seed");
    expect(existsSync(calls)).toBe(false);
  });
});

describe("deploy.ts without --dry-run", () => {
  test("refuses an env file others can read, before any tool runs", async () => {
    const { code, err } = await run(["--env", filledFile]);
    expect(code).toBe(1);
    expect(err).toContain("chmod 600");
    expect(existsSync(calls)).toBe(false);
  });
});
