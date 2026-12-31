import { describe, expect, test } from "bun:test";
import { apiEnv, compose, composeText, v } from "./stack.harness";

describe("docker-compose.yaml", () => {
  test("no service publishes a port", () => {
    for (const [name, service] of Object.entries(compose.services))
      expect(service.ports, `${name} publishes a port`).toBeUndefined();
  });

  test("the data services are on the stack network only; only api and ui join the external proxy network, only api, worker and backup bumail's, only api and worker the antivirus's", () => {
    expect(compose.networks["proxy"]?.external).toBe(true);
    expect(compose.networks["bumail-internal"]?.external).toBe(true);
    expect(compose.networks["scan-internal"]?.external).toBe(true);
    expect(compose.networks["internal"]?.external).toBeUndefined();
    const extra: Record<string, string[]> = {
      api: ["bumail-internal", "proxy", "scan-internal"],
      backup: ["bumail-internal"],
      ui: ["proxy"],
      worker: ["bumail-internal", "scan-internal"],
    };
    for (const [name, service] of Object.entries(compose.services)) {
      const expected = ["internal", ...(extra[name] ?? [])].sort();
      expect([...(service.networks ?? [])].sort(), name).toEqual(expected);
    }
  });

  test("mail leaves over smtp by default, the api key a read-only secret file, never an environment value", () => {
    expect(apiEnv["MAIL_TRANSPORT"]).toBe(v("MAIL_TRANSPORT:-smtp"));
    expect(apiEnv["BUMAIL_URL"]).toBe(
      v("BUMAIL_URL:-http://bumail-app:8090/graphql"),
    );
    expect(apiEnv["BUMAIL_API_KEY_FILE"]).toBe("/run/secrets/mail_api_key");
    expect(composeText).not.toMatch(/bumail_[A-Za-z0-9]/);
    for (const name of ["api", "worker", "backup"])
      expect(compose.services[name]?.secrets, name).toContain("mail_api_key");
    for (const name of ["jobs", "migrate", "ui"])
      expect(compose.services[name]?.secrets, name).not.toContain(
        "mail_api_key",
      );
    // The backup alert uses the Mail API only: the same key file, no SMTP.
    const backup = compose.services["backup"]?.environment ?? {};
    expect(backup["BUMAIL_URL"]).toBe(apiEnv["BUMAIL_URL"]);
    expect(backup["BUMAIL_API_KEY_FILE"]).toBe("/run/secrets/mail_api_key");
    expect(backup["MAIL_URL"]).toBeUndefined();
    // MAIL_URL only serves the smtp transport: never required.
    expect(composeText).not.toContain(v("MAIL_URL:?"));
  });

  test("the Web Push key file is optional, mounted read by the api and the worker only", () => {
    expect(apiEnv["VAPID_KEYS_FILE"]).toBe("/run/secrets/vapid_keys");
    expect(composeText).toContain(v("VAPID_KEYS_FILE:-/dev/null"));
    for (const name of ["api", "worker"])
      expect(compose.services[name]?.secrets, name).toContain("vapid_keys");
    for (const name of ["jobs", "migrate", "ui"])
      expect(compose.services[name]?.secrets, name).not.toContain("vapid_keys");
  });

  test("each service mounts its own identity secrets only, and reads them by file", () => {
    const api = ["clavix_machine_secret", "clavix_webhook_secret"];
    const own: Record<string, string[]> = {
      api,
      worker: api,
      jobs: api,
      migrate: api,
      ui: ["clavix_client_secret", "clavix_session_secret"],
    };
    for (const [name, service] of Object.entries(compose.services)) {
      const mounted = (service.secrets ?? []).filter((s) =>
        s.startsWith("clavix_"),
      );
      expect(mounted.sort(), name).toEqual(own[name] ?? []);
      for (const [key, value] of Object.entries(service.environment ?? {}))
        if (key.startsWith("CLAVIX_") && key.includes("SECRET")) {
          expect(key.endsWith("_FILE"), `${name} ${key}`).toBe(true);
          const named = /\/run\/secrets\/(\w+)\}$/.exec(value)?.[1];
          expect(mounted).toContain(named ?? value);
        }
    }
  });

  test("the UI reaches the API inside and names it outside", () => {
    const env = compose.services["ui"]?.environment ?? {};
    expect(env["API_URL"]).toBe(
      `http://${v(`STACK_PREFIX:+${v("STACK_PREFIX")}-`)}storix-api:3000`,
    );
    expect(env["API_PUBLIC_URL"]).toBe(env["APP_ORIGIN"]);
    expect(apiEnv["CLAVIX_API_ORIGIN"]).toBe(
      v(`CLAVIX_ISSUER:+${env["APP_ORIGIN"]}`),
    );
  });

  test("without CLAVIX_ISSUER every identity value is empty and no secret file is needed", () => {
    for (const [name, service] of Object.entries(compose.services))
      for (const [key, value] of Object.entries(service.environment ?? {}))
        if (key.startsWith("CLAVIX_"))
          expect(value, `${name} ${key}`).toMatch(
            /^\$\{(CLAVIX_[A-Z_]+:-\}|CLAVIX_ISSUER:\+.*\})$/,
          );
    const files = [...composeText.matchAll(/file: (.*storix-.*)/g)].map(
      (match) => match[1],
    );
    expect(files).toHaveLength(4);
    for (const file of files)
      expect(file).toStartWith(v("CLAVIX_SECRETS_DIR:-/dev/null"));
  });

  test("the API, the worker and the jobs wait for a healthy Redis (the rate limits and the queues live in it) and gets REDIS_URL", () => {
    for (const name of ["api", "worker", "jobs"])
      expect(compose.services[name]?.depends_on?.["redis"]?.condition).toBe(
        "service_healthy",
      );
    expect(apiEnv["REDIS_URL"]).toMatch(/^redis:\/\/:\$\{REDIS_PASSWORD:\?\}@/);
  });

  test("the API trusts the docker range as proxies, never a hop count or a vendor keyword", () => {
    expect(apiEnv["TRUSTED_PROXIES"]).toBe(v("TRUSTED_PROXIES:-172.16.0.0/12"));
    expect(composeText).not.toMatch(/CF-Connecting-IP|X-Real-Ip/i);
  });

  test("API_PROXY_SECRET is required and the same variable on the api and the ui", () => {
    expect(apiEnv["API_PROXY_SECRET"]).toBe(v("API_PROXY_SECRET:?"));
    expect(compose.services["ui"]?.environment?.["API_PROXY_SECRET"]).toBe(
      v("API_PROXY_SECRET:?"),
    );
  });

  test("production settings: https origin, required TOTP keys, auto sync for the per-workspace databases", () => {
    expect(apiEnv["NODE_ENV"]).toBe("production");
    expect(apiEnv["UI_ORIGIN"]).toContain(v("UI_HOSTNAME:?"));
    expect(apiEnv["TOTP_KEYS"]).toBe(v("TOTP_KEYS:?"));
    expect(apiEnv["AUDIT_IP_KEY"]).toBe(v("AUDIT_IP_KEY:?"));
    expect(apiEnv["MONGO_AUTO_SYNC"]).toBe("true");
  });

  test("only /public/ is routed to the API, on the one hostname, above the UI", () => {
    const labels = compose.services["api"]?.labels ?? [];
    expect(labels).toContain("traefik.enable=true");
    const rule = labels.find((l) => l.includes(".rule="));
    expect(rule).toContain(
      `Host(\`${v("UI_HOSTNAME:?")}\`) && PathPrefix(\`/public/\`)`,
    );
    expect(labels.some((l) => l.endsWith(".priority=100"))).toBe(true);
    expect(
      labels.some((l) => l.includes("loadbalancer.server.port=3000")),
    ).toBe(true);
    // The data services are never routed.
    for (const name of [
      "mongo",
      "redis",
      "seaweedfs",
      "backup",
      "worker",
      "jobs",
      "migrate",
      "local-backup",
    ])
      expect(compose.services[name]?.labels).toContain("traefik.enable=false");
  });

  test("the UI serves the widget's dist: WIDGET_DIST_DIR set, the dist mounted read only and never created empty", () => {
    const ui = compose.services["ui"];
    expect(ui?.environment?.["WIDGET_DIST_DIR"]).toBe("/widget");
    expect(ui?.volumes).toEqual([
      {
        type: "bind",
        source: v("WIDGET_DIST:-../../storix-widget/dist"),
        target: "/widget",
        read_only: true,
        bind: { create_host_path: false },
      },
    ]);
    // The API serves no widget file.
    expect(apiEnv["WIDGET_DIST_DIR"]).toBeUndefined();
  });

  test("no DNS record is part of the stack", () => {
    expect(composeText).not.toMatch(/cloudflare.*(record|zone)|dns_record/i);
  });
});
