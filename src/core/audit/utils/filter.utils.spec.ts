import { describe, expect, test } from "bun:test";
import { filterOf } from "./filter.utils";

describe("filterOf", () => {
  test("is empty without a filter or a given field", () => {
    expect(filterOf(undefined)).toEqual({});
    expect(filterOf(null)).toEqual({});
    expect(filterOf({})).toEqual({});
  });

  test("narrows on each given field, from included and to excluded", () => {
    const from = new Date("2026-01-01");
    const to = new Date("2026-02-01");
    expect(filterOf({ actorId: "a", targetId: "t", from, to })).toEqual({
      "actor.id": "a",
      "target.id": "t",
      at: { $gte: from, $lt: to },
    });
    expect(filterOf({ to })).toEqual({ at: { $lt: to } });
  });
});
