import { describe, expect, test } from "bun:test";
import {
  codeOf,
  LIST_LINKS,
  linksArea,
  UPDATE_LINK,
} from "../../../../test/links.harness";

const TRASH = "mutation($ids: [ID!]!) { trashNodes(ids: $ids) { id } }";
const RESTORE = "mutation($ids: [ID!]!) { restoreNodes(ids: $ids) { id } }";
const PURGE = "mutation($ids: [ID!]!) { purgeNodes(ids: $ids) }";
const REMOVE =
  "mutation($memberId: ID!, $transferTo: ID) { removeMember(memberId: $memberId, transferTo: $transferTo) }";

describe("what happens to a node's links", () => {
  test("a trashed node's link cannot change and comes back with a restore; a purge deletes it", async () => {
    const area = await linksArea();
    const { owner, folder } = area;
    const { link } = await area.create(owner);
    const change = () =>
      owner.send(UPDATE_LINK, { id: link.id, input: { label: "x" } });

    await owner.send(TRASH, { ids: [folder.id] });
    expect(codeOf(await change())).toBe("shares.errors.not-found");
    expect((await area.stored()).rows).toHaveLength(1);

    await owner.send(RESTORE, { ids: [folder.id] });
    expect((await change()).errors).toBeUndefined();

    await owner.send(TRASH, { ids: [folder.id] });
    const purged = await owner.send(PURGE, { ids: [folder.id] });
    expect(purged.errors).toBeUndefined();
    expect(await area.stored()).toEqual({ rows: [], index: [] });
  });

  test("a member who leaves takes the links they made and re-issued", async () => {
    const area = await linksArea();
    const editor = await area.grantee("EDITOR");
    const theirs = await area.create(editor);
    const reissued = await area.create(area.owner);
    const kept = await area.create(area.owner);
    await editor.send(
      "mutation($id: ID!) { reissueShareLink(id: $id) { token } }",
      { id: reissued.link.id },
    );

    const removed = await area.owner.send(REMOVE, {
      memberId: editor.memberId,
    });
    expect(removed.errors).toBeUndefined();

    const listed = await area.owner.send(LIST_LINKS);
    const found = (listed.data?.["shareLinks"]?.links ?? []) as {
      id: string;
      status: string;
    }[];
    const statuses = new Map(found.map((link) => [link.id, link.status]));
    expect(statuses.get(theirs.link.id)).toBe("REVOKED");
    expect(statuses.get(reissued.link.id)).toBe("REVOKED");
    expect(statuses.get(kept.link.id)).toBe("ACTIVE");
    expect((await area.stored()).index).toMatchObject([
      { linkId: kept.link.id },
    ]);
  });
});
