import { describe, expect, test } from "bun:test";
import { mongoPartOf, workspaceIdsIn } from "./databases";

const id = "0123456789abcdef01234567";
const env = {
  MONGO_CORE_DATABASE: "storix_core",
  MONGO_WORKSPACE_PREFIX: "storix_ws_",
};

describe("the databases backed up", () => {
  test("only the prefix followed by an id is a workspace's", () => {
    const names = [
      `storix_ws_${id}`,
      "storix_core",
      "admin",
      "nxgt-drill-1f0c",
      `storix_ws_${id}_restored`,
      `storix_ws_${id.toUpperCase()}`,
      "storix_ws_restored",
      `copy_storix_ws_${id}`,
      `other_ws_${id}`,
    ];
    expect(workspaceIdsIn(names, env.MONGO_WORKSPACE_PREFIX)).toEqual([id]);
  });

  test("a part names its backup and its database", () => {
    expect(mongoPartOf("core", env)).toEqual({
      name: "core",
      database: "storix_core",
    });
    expect(mongoPartOf(`workspace:${id}`, env)).toEqual({
      name: `workspace-${id}`,
      database: `storix_ws_${id}`,
    });
  });
});
