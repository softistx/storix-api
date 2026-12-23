import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { encodeCursor } from "@/modules/nodes/public";
import { positionOf } from "./personal.utils";

describe("positionOf", () => {
  test("is the start without a cursor", () => {
    expect(positionOf("s", null)).toBeNull();
    expect(positionOf("s", undefined)).toBeNull();
  });

  test("reads the position of this list's cursor", () => {
    const date = new Date("2026-01-01");
    const _id = new ObjectId();
    expect(positionOf("s", encodeCursor("s", [date, _id]))).toEqual({
      date,
      _id,
    });
  });

  test("refuses a cursor of another list or of the wrong shape", () => {
    expect(() =>
      positionOf("s", encodeCursor("t", [new Date(), new ObjectId()])),
    ).toThrow();
    expect(() => positionOf("s", encodeCursor("s", ["a", "b"]))).toThrow();
  });
});
