import { describe, expect, test } from "bun:test";
import { publicWorld } from "../../../../test/public.harness";

const world = publicWorld();

describe("writing with a token", () => {
  test("keeps both of two files of one name, logged under the subject", async () => {
    const app = await world.app();
    const write = await world.token(app, { mode: "UPLOAD" });
    await world.add(write, "a.txt", "one");
    await world.add(write, "a.txt", "two");
    const listed = await world.call(write, "publicNodes");
    expect(
      listed.data?.["publicNodes"].nodes.map((n: { name: string }) => n.name),
    ).toEqual(["a (1).txt", "a.txt"]);
    const log = await world.ctx.w.send(
      app.workspace.owner,
      `{ auditEvents(filter: { action: "file.add" }) { nodes { actor { type id label } } } }`,
      { workspace: app.workspace.id },
    );
    expect(log.data?.["auditEvents"].nodes[0].actor).toEqual({
      type: "CLIENT",
      id: app.app.id,
      label: "visitor-1",
    });
  });
});
