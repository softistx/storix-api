import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// backup-alert is a POSIX shell script that runs in the backup container with
// curl. These specs run it with the real curl against a local stand-in of the
// bumail Mail API.
const script = join(import.meta.dir, "backup", "backup-alert");

interface SendInput {
  from: string;
  to: string[];
  subject: string;
  text: string;
  html: string;
  idempotencyKey: string;
}
interface Received {
  authorization: string | null;
  query: string;
  input: SendInput;
}
interface Answer {
  status?: number;
  body: unknown;
}

const sentAnswer: Answer = {
  body: { data: { sendEmail: { id: "send-1", status: "QUEUED" } } },
};
const refusal = (code: string, status = 200): Answer => ({
  status,
  body: {
    errors: [{ message: "about ops@example.com", extensions: { code } }],
    data: null,
  },
});

let root: string;
let backups: string;
let keyFile: string;
let received: Received[];
let answers: Answer[];
let server: ReturnType<typeof Bun.serve>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "backup-alert-"));
  backups = join(root, "backups");
  await mkdir(backups);
  keyFile = join(root, "mail_api_key");
  await writeFile(keyFile, "bumail_test\n", { mode: 0o600 });
  received = [];
  answers = [];
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const body = (await request.json()) as {
        query: string;
        variables: { input: SendInput };
      };
      received.push({
        authorization: request.headers.get("authorization"),
        query: body.query,
        input: body.variables.input,
      });
      // The last answer repeats.
      const answer =
        (answers.length > 1 ? answers.shift() : answers[0]) ?? sentAnswer;
      return Response.json(answer.body, { status: answer.status ?? 200 });
    },
  });
});

afterEach(async () => {
  await server.stop(true);
  await rm(root, { recursive: true, force: true });
});

const settings = () => ({
  BACKUP_ALERT_TO: "ops@example.com",
  MAIL_FROM: "no-reply@example.com",
  BUMAIL_URL: `http://127.0.0.1:${server.port}/graphql`,
  BUMAIL_API_KEY_FILE: keyFile,
});

async function run(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawn(["sh", script, ...args], {
    env: {
      PATH: Bun.env["PATH"] ?? "",
      BACKUP_DIR: backups,
      BACKUP_ALERT_RETRY_DELAY: "0",
      ...settings(),
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  // The key never reaches the log.
  expect(out + err).not.toContain("bumail_test");
  return { out, err, code };
}

const stamp = (seconds: number) =>
  String(Math.floor(Date.now() / 1000) - seconds);

describe("backup-alert", () => {
  test("does nothing without BACKUP_ALERT_TO", async () => {
    const { code } = await run(["failed", "exit 1"], { BACKUP_ALERT_TO: "" });
    expect(code).toBe(0);
    expect(received).toEqual([]);
  });

  test("failed: one sendEmail with the key from its file", async () => {
    const { code, out } = await run(["failed", "exit 1"]);
    expect(code).toBe(0);
    expect(out).toContain("mailed ops@example.com");
    expect(received).toHaveLength(1);
    const [call] = received;
    expect(call?.authorization).toBe("Bearer bumail_test");
    expect(call?.query).toContain("sendEmail(input: $input)");
    expect(call?.input.from).toBe('"storix" <no-reply@example.com>');
    expect(call?.input.to).toEqual(["ops@example.com"]);
    expect(call?.input.subject).toBe("[storix] backup FAILED");
    expect(call?.input.text).toContain("(exit 1)");
    expect(call?.input.text).toContain("\nSee: docker logs");
    expect(call?.input.html).toContain("&lt;the backup container&gt;");
    expect(call?.input.idempotencyKey).toStartWith("storix/backup-failed/");
  });

  test("the offsite prefix is in the subject; quotes and backslashes stay valid JSON", async () => {
    const detail = 'mongodump said "no" \\ twice';
    await run(["failed", detail], { BACKUP_S3_PREFIX: "storix-demo" });
    expect(received[0]?.input.subject).toBe("[storix-demo] backup FAILED");
    expect(received[0]?.input.text).toContain(detail);
  });

  test("a refusal is final: one attempt, exit 1, the code and no detail", async () => {
    for (const answer of [
      refusal("SEND_DOMAIN_UNVERIFIED"),
      refusal("UNAUTHENTICATED", 401),
      { body: { data: { sendEmail: { id: "s", status: "REFUSED" } } } },
    ]) {
      received = [];
      answers = [answer];
      const { code, err } = await run(["failed", "x"]);
      expect(code).toBe(1);
      expect(received).toHaveLength(1);
      expect(err).toContain("could not mail ops@example.com");
      expect(err).not.toContain("about ");
    }
  });

  test("a retryable failure is retried with the same key, then succeeds", async () => {
    answers = [
      { status: 503, body: {} },
      refusal("SEND_RATE_LIMITED", 429),
      sentAnswer,
    ];
    const { code } = await run(["failed", "x"]);
    expect(code).toBe(0);
    expect(received).toHaveLength(3);
    const keys = received.map((call) => call.input.idempotencyKey);
    expect(new Set(keys).size).toBe(1);
  });

  test("an outage stops after three attempts and exits 1", async () => {
    answers = [{ status: 502, body: {} }];
    const { code, err } = await run(["failed", "x"]);
    expect(code).toBe(1);
    expect(received).toHaveLength(3);
    expect(err).toContain("HTTP 502");
  });

  test("an answer without a send id is not a success", async () => {
    answers = [{ body: { data: null } }];
    expect((await run(["failed", "x"])).code).toBe(1);
  });

  test("an unreachable bumail exits 1", async () => {
    const { code, err } = await run(["failed", "x"], {
      BUMAIL_URL: "http://127.0.0.1:1/graphql",
    });
    expect(code).toBe(1);
    expect(err).toContain("bumail not reached");
  });

  test("a missing, empty or malformed key file sends nothing", async () => {
    const empty = join(root, "empty");
    const other = join(root, "other");
    await writeFile(empty, "");
    await writeFile(other, "not-a-key");
    for (const BUMAIL_API_KEY_FILE of ["", join(root, "none"), empty, other]) {
      const { code, err } = await run(["failed", "x"], {
        BUMAIL_API_KEY_FILE,
      });
      expect(code).toBe(1);
      expect(err).toContain("BUMAIL_API_KEY_FILE");
      expect(err).not.toContain("not-a-key");
    }
    expect(received).toEqual([]);
  });

  test("a missing MAIL_FROM sends nothing", async () => {
    const { code, err } = await run(["failed", "x"], { MAIL_FROM: "" });
    expect(code).toBe(1);
    expect(err).toContain("MAIL_FROM is not set");
    expect(received).toEqual([]);
  });

  test("check: a success under 26 h old sends nothing", async () => {
    await writeFile(join(backups, "last-success"), stamp(25 * 3600));
    expect((await run(["check"])).code).toBe(0);
    expect(received).toEqual([]);
  });

  test("check: older than 26 h mails once, then waits 24 h", async () => {
    await writeFile(join(backups, "last-success"), stamp(27 * 3600));
    await run(["check"]);
    expect(received[0]?.input.subject).toBe("[storix] backup is stale");
    await run(["check"]);
    expect(received).toHaveLength(1);
    // 25 h later it reminds again.
    await writeFile(join(backups, "last-alert"), stamp(25 * 3600));
    await run(["check"]);
    expect(received).toHaveLength(2);
  });

  test("check: a failed send records nothing and the next hour sends the same mail", async () => {
    await writeFile(join(backups, "last-success"), stamp(30 * 3600));
    answers = [{ status: 503, body: {} }];
    expect((await run(["check"])).code).toBe(1);
    expect(await Bun.file(join(backups, "last-alert")).exists()).toBe(false);
    answers = [sentAnswer];
    await Bun.sleep(1100);
    expect((await run(["check"])).code).toBe(0);
    // Same key, same message: bumail would refuse another one under that key.
    expect(received.at(-1)?.input).toEqual(received[0]?.input);
  });

  test("check: a fresh volume is measured from the first check, not from the epoch", async () => {
    await run(["check"]);
    expect(received).toEqual([]);
    expect(await Bun.file(join(backups, "first-seen")).exists()).toBe(true);
    await writeFile(join(backups, "first-seen"), stamp(27 * 3600));
    await run(["check"]);
    expect(received).toHaveLength(1);
  });

  test("check: a fresh backup clears last-alert, so a later outage mails again", async () => {
    await writeFile(join(backups, "last-success"), stamp(3600));
    await writeFile(join(backups, "last-alert"), stamp(3600));
    await run(["check"]);
    expect(await Bun.file(join(backups, "last-alert")).exists()).toBe(false);
  });

  test("an unknown mode is a usage error", async () => {
    expect((await run(["bogus"])).code).toBe(2);
  });
});
