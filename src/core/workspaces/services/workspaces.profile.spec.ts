import { beforeAll, describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { tenancy } from "@/config/tenancy";
import { world } from "../../../../test/workspaces.harness";
import { workspacesMongo } from "../models";
import { updateProfile, workspaceOfLogo } from "./workspaces.profile";

const KEY = "0b0f4f0e-9c57-4d0e-8a57-1d9d9d6b2f10";

let w: Awaited<ReturnType<typeof world>>;
let id: string;
beforeAll(async () => {
  w = await world();
  id = (await w.workspaceOf()).id;
});

describe("a workspace's profile", () => {
  test("answers what was there before, and keeps the version", async () => {
    const mongo = workspacesMongo(tenancy.core);
    const version = (await mongo.db.workspaces.findById(id))?.version;
    const before = await updateProfile(mongo, id, { logoKey: KEY });
    expect(before?.logoKey).toBeNull();
    const next = await updateProfile(mongo, id, { name: "Renamed" });
    expect(next?.logoKey).toBe(KEY);
    expect((await mongo.db.workspaces.findById(id))?.version).toBe(version);
    const unknown = new ObjectId().toHexString();
    expect(await updateProfile(mongo, unknown, { name: "x" })).toBeNull();
  });

  test("a document stored before the fields reads as having neither", async () => {
    const mongo = workspacesMongo(tenancy.core);
    await mongo.db.workspaces.raw.updateOne(
      { _id: new ObjectId(id) },
      { $unset: { logoKey: "", iconName: "" } },
      { bypassDocumentValidation: true },
    );
    const before = await updateProfile(mongo, id, { name: "Old" });
    expect(before).toMatchObject({ logoKey: null, iconName: null });
  });

  test("finds the active workspace that shows a logo", async () => {
    const mongo = workspacesMongo(tenancy.core);
    await updateProfile(mongo, id, { logoKey: KEY });
    expect(await workspaceOfLogo(mongo, KEY)).toBe(id);
    expect(await workspaceOfLogo(mongo, crypto.randomUUID())).toBeNull();
  });
});
