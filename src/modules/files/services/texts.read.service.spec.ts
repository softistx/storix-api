import { describe, expect, test } from "bun:test";
import { store } from "@/config/tenancy";
import { filesWorld } from "../../../../test/files.harness";
import { setup } from "../../../../test/nodes.harness";
import { filesMongo } from "../models";
import { passageOf } from "../utils";
import { readPassages } from "./texts.read.service";

const files = filesWorld();

describe("readPassages", () => {
  test("answers a passage per pattern for the asked blobs only", async () => {
    const { workspace } = await setup(files.ctx.w);
    const mongo = filesMongo(await store.databaseOf(workspace.id));
    await mongo.db.fileTexts.raw.insertMany(
      ["asked", "other"].map((key) => ({
        key,
        status: "extracted",
        text: "un deux trois",
        truncated: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      })) as never,
    );
    const found = await readPassages(mongo, ["asked"], [/deux/, /quatre/]);
    expect([...found.keys()]).toEqual(["asked"]);
    const [deux, quatre] = found.get("asked") ?? [];
    expect(passageOf(deux ?? "")).toBe("un deux trois");
    expect(quatre).toBeNull();
    expect((await readPassages(mongo, [], [/deux/])).size).toBe(0);
  });
});
