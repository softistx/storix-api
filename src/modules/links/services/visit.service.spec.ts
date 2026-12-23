import { describe, expect, spyOn, test } from "bun:test";
import { everyDocument } from "../../../../test/links.harness";
import {
  OPEN_LINK,
  SHARE_LINK,
  visitorWorld,
} from "../../../../test/links.visitor.harness";

const t = visitorWorld();
const PASSWORD = "correct horse battery";

// Every Redis key and value, as one text.
async function everyKey(): Promise<string> {
  const keys = (await t.state.client.send("KEYS", ["*"])) as string[];
  const texts = [];
  for (const key of keys) {
    const type = (await t.state.client.send("TYPE", [key])) as string;
    const value =
      type === "string"
        ? await t.state.client.send("GET", [key])
        : await t.state.client.send("HGETALL", [key]).catch(() => type);
    texts.push(`${key} ${JSON.stringify(value)}`);
  }
  return texts.join("\n");
}

describe("a visit of a share link", () => {
  test("leaves no token, password or grant in a store or a log", async () => {
    const lines: string[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map(
      (name) =>
        spyOn(console, name).mockImplementation((...args: unknown[]) => {
          lines.push(Bun.inspect(args));
        }),
    );
    const out = spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    const a = await t.area();
    const file = await t.file(a, a.folder.id, "a.txt");
    const { token } = await a.create(a.owner, { password: PASSWORD });
    await t.ask(OPEN_LINK, { token, password: "a wrong password" });
    const grant = await t.open(token, PASSWORD);
    await t.ask(SHARE_LINK, { token }, grant);
    await t.media(file.key, grant);

    const seen = [
      await everyDocument(a.workspace.id),
      await everyKey(),
      lines.join("\n"),
    ].join("\n");
    out.mockRestore();
    for (const spy of spies) spy.mockRestore();

    expect(seen).toContain("storix.link-grant");
    for (const secret of [token, PASSWORD, "a wrong password", grant]) {
      expect(seen).not.toContain(secret);
    }
  });

  test("opens nothing when Redis stops answering", async () => {
    const a = await t.area();
    const file = await t.file(a, a.folder.id, "a.txt");
    const { token } = await a.create(a.owner);
    const grant = await t.open(token);

    await t.state.redis.stop();
    const shown = await t.ask(SHARE_LINK, { token });
    const opened = await t.ask(OPEN_LINK, { token });
    const read = await t.media(file.key, grant);

    expect(a.w.codeOf(shown)).toBe("links.errors.unavailable");
    expect(a.w.codeOf(opened)).toBe("links.errors.unavailable");
    expect(read.status).toBe(503);
  }, 120_000);
});
