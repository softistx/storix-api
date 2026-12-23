import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { touchBinding, USED_EVERY_MS } from "./bindings";

describe("touchBinding", () => {
  test("writes nothing within a minute of the last stamp", async () => {
    const now = new Date("2030-01-01T00:01:00Z");
    const lastUsedAt = new Date(now.getTime() - USED_EVERY_MS + 1);
    // No database is given: a write would throw.
    await touchBinding(undefined, { _id: new ObjectId(), lastUsedAt }, now);
    expect(lastUsedAt.getTime()).toBeLessThan(now.getTime());
  });
});
