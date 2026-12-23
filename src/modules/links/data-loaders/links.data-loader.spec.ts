import { describe, expect, test } from "bun:test";
import { linksArea } from "../../../../test/links.harness";

const TWO =
  "query($a: ID!, $b: ID!) { a: node(id: $a) { links { id nodeName } } b: node(id: $b) { links { id nodeName } } }";

describe("the link loaders", () => {
  test("give each node its own links, and each link its node's name", async () => {
    const area = await linksArea();
    const { owner, folder } = area;
    const other = await owner.folder(area.root.id, "Notes");
    const mine = await area.create(owner);
    const theirs = await area.create(owner, { nodeId: other.id });
    const result = await owner.send(TWO, { a: folder.id, b: other.id });
    expect(result.data).toEqual({
      a: { links: [{ id: mine.link.id, nodeName: "Plans" }] },
      b: { links: [{ id: theirs.link.id, nodeName: "Notes" }] },
    });
  });
});
