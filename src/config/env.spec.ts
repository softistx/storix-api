import { afterAll, describe, expect, test } from "bun:test";
import { clavixVariables } from "./clavix.settings.harness";

// env.ts reads Bun.env once, at import: each case is a fresh process.
const SECRET = "s".repeat(32);
const { variables: clavix, remove } = clavixVariables();
afterAll(remove);
const base = {
  NODE_ENV: "production",
  MONGO_URI: "mongodb://localhost:27017",
  UI_ORIGIN: "https://storix.test",
  MAIL_FROM: "noreply@storix.test",
  MAIL_TRANSPORT: "smtp",
  MAIL_URL: "smtp://localhost:1025",
  REDIS_URL: "redis://localhost:6379",
  TRUSTED_PROXIES: "10.0.0.0/8",
  API_PROXY_SECRET: SECRET,
  AUDIT_IP_KEY: SECRET,
  ...clavix,
};

async function load(overrides: Record<string, string | undefined>, print = "") {
  const env: Record<string, string> = {
    PATH: process.env["PATH"] ?? "",
    HOME: process.env["HOME"] ?? "",
  };
  for (const [key, value] of Object.entries({ ...base, ...overrides })) {
    if (value !== undefined) env[key] = value;
  }
  const proc = Bun.spawn(
    [
      "bun",
      "--no-env-file",
      "-e",
      `const { env } = await import("./src/config/env"); ${print}`,
    ],
    { cwd: `${import.meta.dir}/../..`, env, stdout: "pipe", stderr: "pipe" },
  );
  const [stderr, stdout, code] = await Promise.all([
    new Response(proc.stderr).text(),
    new Response(proc.stdout).text(),
    proc.exited,
  ]);
  return { code, stderr, stdout: stdout.trim() };
}

describe("env in production", () => {
  test("a complete environment loads", async () => {
    expect((await load({})).code).toBe(0);
  });

  for (const name of [
    "UI_ORIGIN",
    "MAIL_FROM",
    "REDIS_URL",
    "TRUSTED_PROXIES",
    "API_PROXY_SECRET",
    "AUDIT_IP_KEY",
    "CLAVIX_ISSUER",
    "CLAVIX_AUDIENCE",
    "CLAVIX_API_ORIGIN",
    "CLAVIX_SCOPE",
    "CLAVIX_WEBHOOK_SECRET_FILE",
    "CLAVIX_MACHINE_CLIENT_ID",
    "CLAVIX_MACHINE_SECRET_FILE",
  ]) {
    test(`${name} is required`, async () => {
      const { code, stderr } = await load({ [name]: undefined });
      expect(code).not.toBe(0);
      expect(stderr).toContain(name);
    });
  }

  test("MAIL_TRANSPORT is api or smtp, smtp by default, bumail an alias of api", async () => {
    const show = "console.log(env.MAIL_TRANSPORT)";
    expect((await load({ MAIL_TRANSPORT: "carrier-pigeon" })).code).not.toBe(0);
    expect((await load({ MAIL_TRANSPORT: undefined }, show)).stdout).toBe(
      "smtp",
    );
    expect((await load({ MAIL_TRANSPORT: "api" }, show)).stdout).toBe("api");
    expect((await load({ MAIL_TRANSPORT: "bumail" }, show)).stdout).toBe("api");
    expect((await load({ MAIL_URL: "http://x" })).code).not.toBe(0);
  });

  test("AUDIT_IP_KEY needs at least 32 characters", async () => {
    const short = await load({ AUDIT_IP_KEY: "k".repeat(31) });
    expect(short.code).not.toBe(0);
    expect(short.stderr).toContain("at least 32 characters");
  });

  test("API_PROXY_SECRET needs at least 32 characters", async () => {
    const short = await load({ API_PROXY_SECRET: "s".repeat(31) });
    expect(short.code).not.toBe(0);
    expect(short.stderr).toContain("at least 32 characters");
    expect((await load({ API_PROXY_SECRET: "s".repeat(32) })).code).toBe(0);
  });

  test("no CLAVIX_* at all stops the boot", async () => {
    const none = Object.fromEntries(
      Object.keys(clavix).map((name) => [name, undefined]),
    );
    const { code, stderr } = await load(none);
    expect(code).not.toBe(0);
    expect(stderr).toContain("CLAVIX_ISSUER");
  });

  test("TOTP_KEYS is optional, kept for a rollback", async () => {
    expect((await load({ TOTP_KEYS: undefined })).code).toBe(0);
  });

  test("UI_ORIGIN must be https", async () => {
    const { code } = await load({ UI_ORIGIN: "http://storix.test" });
    expect(code).not.toBe(0);
  });

  const KEY = "c3RvcmF4LXNwZWMtdG90cC1rZXktMzItYnl0ZXMhISE";
  const OTHER = "b3RoZXIta2V5LW90aGVyLWtleS1vdGhlci1rZXktMzM";
  const DEV = "c3RvcmF4LWRldmVsb3BtZW50LXRvdHAta2V5LTMhISE";

  test("TOTP_KEYS refuses an entry with no id", async () => {
    const { code, stderr } = await load({ TOTP_KEYS: KEY });
    expect(code).not.toBe(0);
    expect(stderr).toContain("TOTP_KEYS");
    expect((await load({ TOTP_KEYS: `:${KEY}` })).code).not.toBe(0);
  });

  test("TOTP_KEYS refuses two keys with the same id", async () => {
    const { code, stderr } = await load({ TOTP_KEYS: `k1:${KEY},k1:${OTHER}` });
    expect(code).not.toBe(0);
    expect(stderr).toContain("two keys have the same id");
  });

  test("TOTP_KEYS refuses a key that is not 32 bytes in base64", async () => {
    const { code, stderr } = await load({ TOTP_KEYS: "k1:too-short" });
    expect(code).not.toBe(0);
    expect(stderr).toContain("not 32 bytes in base64");
  });

  test("TOTP_KEYS refuses the development key in production, and takes a rotation", async () => {
    const dev = await load({ TOTP_KEYS: `k1:${DEV}` });
    expect(dev.code).not.toBe(0);
    expect(dev.stderr).toContain("the development key is refused");
    expect((await load({ TOTP_KEYS: `k2:${OTHER},k1:${KEY}` })).code).toBe(0);
  });

  test("an empty TRUSTED_PROXIES is unset, so refused", async () => {
    expect((await load({ TRUSTED_PROXIES: " , " })).code).not.toBe(0);
  });
});

describe("env outside production", () => {
  test("only MONGO_URI is required", async () => {
    const { code } = await load({
      NODE_ENV: "development",
      UI_ORIGIN: undefined,
      MAIL_FROM: undefined,
      MAIL_URL: undefined,
      REDIS_URL: undefined,
      TRUSTED_PROXIES: undefined,
      API_PROXY_SECRET: undefined,
      ...Object.fromEntries(
        Object.keys(clavix).map((name) => [name, undefined]),
      ),
    });
    expect(code).toBe(0);
  });

  test("a set API_PROXY_SECRET is still checked", async () => {
    const { code } = await load({
      NODE_ENV: "development",
      API_PROXY_SECRET: "short",
    });
    expect(code).not.toBe(0);
  });
});
