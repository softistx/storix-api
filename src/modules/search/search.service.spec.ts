import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { store } from "@/config/tenancy";
import { sharesMongo } from "@/modules/shares/public";
import type { NodeView } from "../../../test/nodes.harness";
import { searchArea } from "../../../test/search.harness";
import { matchOf, pipelineOf } from "./search.utils";

const input = {
  query: "report",
  families: [],
  tags: [],
  folderId: null,
  ownership: null,
  modifiedFrom: null,
  modifiedTo: null,
};

describe("the cost of a search", () => {
  test("answers within budget over 5,000 nodes and 200 grants", async () => {
    const a = await searchArea();
    const folders: NodeView[] = [];
    for (let n = 0; n < 10; n++) {
      folders.push(await a.owner.folder(a.root.id, `folder ${n}`));
    }
    const rows = Array.from({ length: 5000 }, (_, i) =>
      a.row(folders[i % 10] ?? a.root, `report ${i}.txt`, { tags: ["draft"] }),
    );
    await a.insert(rows);
    const member = await a.w.join(a.workspace, "MEMBER");
    const grants = sharesMongo(await store.databaseOf(a.workspace.id));
    await grants.db.grants.raw.insertMany(
      rows.slice(0, 200).map((row) => ({
        _id: new ObjectId(),
        nodeId: row._id,
        principal: { type: "MEMBER", id: new ObjectId(member.memberId) },
        role: "VIEWER",
        grantedBy: a.workspace.owner.principal.accountId,
      })) as never,
      { bypassDocumentValidation: true },
    );
    const started = performance.now();
    const shared = await a.search(member.user, "report draft", { first: 50 });
    const own = await a.search(a.workspace.owner, "report", { first: 50 });
    expect(performance.now() - started).toBeLessThan(5000);
    expect(shared.hits).toHaveLength(50);
    expect(own.hits).toHaveLength(50);
  });

  test("reads an index for the scope, never the whole collection", async () => {
    const a = await searchArea();
    // A tree the caller is a small part of, so the planner has something to skip.
    await a.insert(
      Array.from({ length: 500 }, (_, i) => ({
        ...a.row(a.root, `report ${i}.txt`),
        ownerId: i < 10 ? a.workspace.owner.principal.accountId : "someone",
      })),
    );
    for (const granted of [[], [new ObjectId()]]) {
      const explained = await a.mongo.db.nodes.raw
        .aggregate(
          pipelineOf(
            matchOf(input, a.workspace.owner.principal.accountId, granted),
            "report",
            20,
            null,
          ),
        )
        .explain("queryPlanner");
      const plan = JSON.stringify(explained, (key, value) =>
        key === "rejectedPlans" ? undefined : value,
      );
      expect(plan).toContain("IXSCAN");
      expect(plan).not.toContain("COLLSCAN");
    }
  });
});
