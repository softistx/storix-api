import { describe, expect, test } from "bun:test";
import { migrate, rollback } from "@softistx/mongo/migrations";
import { connection } from "@/config/db";
import { workspacesIcon } from "./2027-01-09-workspaces-icon.migration";

describe("the workspaces icon migration", () => {
  test("fills the workspaces that lack the fields, and leaves the others", async () => {
    const db = connection.client.db("storix_icon_migration_spec");
    const rows = db.collection<{
      _id: string;
      logoKey?: string | null;
      iconName?: string | null;
    }>("workspaces");
    await rows.insertMany([
      { _id: "old" },
      { _id: "set", iconName: "classic/solid/briefcase" },
    ]);
    await migrate(db, [workspacesIcon]);
    const expected = [
      { _id: "old", logoKey: null, iconName: null },
      { _id: "set", iconName: "classic/solid/briefcase", logoKey: null },
    ];
    expect<unknown>(await rows.find().sort({ _id: 1 }).toArray()).toEqual(
      expected,
    );
    await rollback(db, [workspacesIcon]);
    expect<unknown>(await rows.find().sort({ _id: 1 }).toArray()).toEqual(
      expected,
    );
  });
});
