import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { encodeCursor } from "@/modules/nodes/public";
import type { UsageDoc } from "./models";
import { cursorId, usageView } from "./usages.utils";

const at = new Date("2027-01-01T00:00:00Z");
const doc = {
  id: "u1",
  _id: new ObjectId(),
  fileId: new ObjectId(),
  app: "a1",
  refType: "product",
  refId: "7",
  label: "Product 7",
  url: null,
  createdAt: at,
  updatedAt: at,
} as UsageDoc;

describe("usage views", () => {
  test("name the app of the binding, and the file as a string", () => {
    const view = usageView(doc, new Map([["a1", "Shop"]]));
    expect(view).toMatchObject({
      appId: "a1",
      app: "Shop",
      fileId: doc.fileId.toHexString(),
      url: null,
    });
  });
});

describe("usage cursors", () => {
  test("give back the id of their own list", () => {
    const after = encodeCursor("mine", [doc._id]);
    expect(cursorId("mine", after).equals(doc._id)).toBe(true);
  });

  test("are refused for another list, or when they hold no id", () => {
    const other = encodeCursor("other", [doc._id]);
    const text = encodeCursor("mine", ["nope"]);
    for (const after of [other, text]) {
      expect(() => cursorId("mine", after)).toThrow();
    }
  });
});
