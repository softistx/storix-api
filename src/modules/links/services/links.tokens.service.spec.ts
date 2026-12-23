import { describe, expect, spyOn, test } from "bun:test";
import {
  everyDocument,
  LIST_LINKS,
  linksArea,
  NODE_LINKS,
  REISSUE_LINK,
  REVOKE_LINK,
  UPDATE_LINK,
} from "../../../../test/links.harness";
import { hashToken } from "../utils";

const PASSWORD = "correct-horse-battery";

// Everything the process writes to its console and its standard streams.
function outputs() {
  const written: string[] = [];
  const keep = (...args: unknown[]) => {
    written.push(args.map((arg) => Bun.inspect(arg)).join(" "));
    return true;
  };
  const spies = [
    ...(["log", "info", "warn", "error", "debug"] as const).map((method) =>
      spyOn(console, method).mockImplementation(keep),
    ),
    spyOn(process.stdout, "write").mockImplementation(keep),
    spyOn(process.stderr, "write").mockImplementation(keep),
  ];
  const restore = () => {
    for (const spy of spies) spy.mockRestore();
  };
  return { written, restore };
}

describe("share link secrets", () => {
  test("a token is in the answer that issues it and nowhere else", async () => {
    const area = await linksArea();
    const { owner, folder } = area;
    const seen = outputs();
    const answers: unknown[] = [];
    const created = await area.create(owner, { password: PASSWORD });
    const id = created.link.id;
    const again = await owner.send(REISSUE_LINK, { id });
    const token = again.data?.["reissueShareLink"]?.token as string;
    for (const [query, variables] of [
      [UPDATE_LINK, { id, input: { label: "Board" } }],
      [LIST_LINKS, {}],
      [NODE_LINKS, { id: folder.id }],
      [REVOKE_LINK, { id }],
    ] as const) {
      const result = await owner.send(query, variables);
      expect(result.errors).toBeUndefined();
      answers.push(result.data);
    }
    seen.restore();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(token).not.toBe(created.token);
    const documents = await everyDocument(area.workspace.id);
    // The scan does see the link: its hash is stored, and its audit events.
    expect(documents).toContain(hashToken(token));
    expect(documents).toContain("link.reissue");
    const elsewhere = [
      documents,
      JSON.stringify(answers),
      seen.written.join("\n"),
    ].join("\n");
    for (const secret of [created.token, token, PASSWORD]) {
      expect(elsewhere).not.toContain(secret);
    }
  });

  test("the index follows the one token the link has", async () => {
    const area = await linksArea();
    const { owner } = area;
    const { link, token } = await area.create(owner);
    expect((await area.stored()).index).toMatchObject([
      { linkId: link.id, tokenHash: hashToken(token) },
    ]);
    const again = await owner.send(REISSUE_LINK, { id: link.id });
    const next = again.data?.["reissueShareLink"]?.token as string;
    const { index, rows } = await area.stored();
    expect(index).toMatchObject([{ tokenHash: hashToken(next) }]);
    expect(rows[0]?.["hint"]).toBe(next.slice(-4));
    await owner.send(REVOKE_LINK, { id: link.id });
    expect((await area.stored()).index).toHaveLength(0);
  });
});
