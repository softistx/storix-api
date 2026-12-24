import { describe, expect, test } from "bun:test";
import { aiArea, answering } from "../../../../test/ai.harness";
import { field } from "../../../../test/files.area";
import { filesWorld } from "../../../../test/files.harness";

const files = filesWorld();
const READ = `query($a: ID!, $b: ID!) {
  a: node(id: $a) { ... on File { aiTags aiDescription } }
  b: node(id: $b) { ... on File { aiTags aiDescription } }
}`;

describe("the AI fields of a file", () => {
  test("are read by blob key, empty when the AI said nothing", async () => {
    const a = await aiArea(files);
    const read = await a.picture("read.png");
    const unread = await a.picture("unread.png");
    await a.run(read.key, answering());
    const result = await a.send(READ, { a: read.id, b: unread.id });
    expect(field(result, "a")).toEqual({
      aiTags: ["beach", "sunset"],
      aiDescription: "A beach at sunset",
    });
    expect(field(result, "b")).toEqual({ aiTags: [], aiDescription: null });
  });

  test("a stranger never reads them", async () => {
    const a = await aiArea(files);
    const other = await aiArea(files);
    const file = await a.picture("private.png");
    await a.run(file.key, answering());
    const query = `query($id: ID!) { node(id: $id) { ... on File { aiTags } } }`;
    for (const at of [a.at, other.at]) {
      const result = await files.ctx.w.send(other.workspace.owner, query, {
        ...at,
        variables: { id: file.id },
      });
      expect(JSON.stringify(result)).not.toContain("sunset");
    }
  });
});
