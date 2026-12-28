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

  test("looks for every word in the name or the slug, accents aside", () => {
    expect(workspaceFilterOf({ search: "  " })).toEqual({});
    const found = JSON.stringify(
      workspaceFilterOf({ search: "été nord", plan: "TEAM" }),
      (_, value) => (value instanceof RegExp ? value.source : value),
    );
    expect(found).toContain('"plan":"TEAM"');
    expect(found).toContain('"name"');
    expect(found).toContain('"slug"');
  });
});
