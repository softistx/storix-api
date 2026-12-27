import { describe, expect, test } from "bun:test";
import { workspaceFilterOf } from "./filter.utils";

describe("the filter of the console's workspace list", () => {
  test("keeps everything when nothing is asked", () => {
    expect(workspaceFilterOf({ status: null, plan: undefined })).toEqual({});
  });

  test("turns each choice into the stored field", () => {
    expect(
      workspaceFilterOf({ status: "ACTIVE", suspended: true, plan: "TEAM" }),
    ).toEqual({
      status: "active",
      suspendedAt: { $ne: null },
      plan: "TEAM",
    });
    expect(workspaceFilterOf({ suspended: false })).toEqual({
      suspendedAt: null,
    });
  });
});
