import { describe, expect, test } from "bun:test";
import { isBlockedScan, mayOpenScanned } from "./scan.rules";

describe("mayOpenScanned", () => {
  test("nobody opens an infected blob, not even who uploaded it", () => {
    const blob = { scan: "INFECTED" as const, uploadedBy: "a" };
    expect(mayOpenScanned(blob, "a")).toBe(false);
    expect(mayOpenScanned(blob, null)).toBe(false);
  });

  test("a pending blob is its uploader's alone", () => {
    const blob = { scan: "PENDING" as const, uploadedBy: "a" };
    expect(mayOpenScanned(blob, "a")).toBe(true);
    expect(mayOpenScanned(blob, "b")).toBe(false);
    expect(mayOpenScanned(blob, null)).toBe(false);
    expect(mayOpenScanned({ scan: "PENDING" }, null)).toBe(false);
  });

  test("clean, unscannable and never scanned are open", () => {
    for (const scan of ["CLEAN", "UNSCANNABLE", undefined] as const) {
      expect(mayOpenScanned(scan ? { scan } : {}, null)).toBe(true);
    }
  });
});

test("only pending and infected are blocked", () => {
  expect(isBlockedScan("PENDING")).toBe(true);
  expect(isBlockedScan("INFECTED")).toBe(true);
  expect(isBlockedScan("CLEAN")).toBe(false);
  expect(isBlockedScan(undefined)).toBe(false);
});
