import { describe, expect, test } from "bun:test";
import { migrate } from "@softistx/mongo/migrations";
import { connection } from "@/config/db";
import { nodesNamesNfc } from "./2026-12-22-nodes-names-nfc.migration";

describe("the NFC names migration", () => {
  test("composes decomposed names and leaves the rest", async () => {
    const db = connection.client.db("storix_nodes_nfc_spec");
    await db
      .collection("nodes")
      .insertMany([{ name: "Élève".normalize("NFD") }, { name: "plain" }]);
    await migrate(db, [nodesNamesNfc]);
    const names = await db.collection("nodes").find().toArray();
    expect(names.map((n) => n["name"])).toEqual(["Élève", "plain"]);
  });
});
