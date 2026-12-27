import { describe, expect, test } from "bun:test";
import { migrate, rollback } from "@softistx/mongo/migrations";
import { connection } from "@/config/db";
import { workspacesSuspension } from "./2027-01-08-workspaces-suspension.migration";

describe("the workspaces suspension migration", () => {
  test("fills the workspaces that lack the fields, and leaves the others", async () => {
    const db = connection.client.db("storix_suspension_migration_spec");
    const rows = db.collection<{ _id: string; suspendedAt?: Date | null }>(
      "workspaces",
    );
    const since = new Date("2027-01-01T00:00:00Z");
    await rows.insertMany([
      { _id: "old" },
      { _id: "held", suspendedAt: since, plan: "TEAM" } as never,
    ]);
    await migrate(db, [workspacesSuspension]);
    const expected = [
      { _id: "held", suspendedAt: since, plan: "TEAM" },
      { _id: "old", suspendedAt: null, plan: "FREE" },
    ];
    expect<unknown>(await rows.find().sort({ _id: 1 }).toArray()).toEqual(
      expected,
    );
    await rollback(db, [workspacesSuspension]);
    expect<unknown>(await rows.find().sort({ _id: 1 }).toArray()).toEqual(
      expected,
    );
  });
});
