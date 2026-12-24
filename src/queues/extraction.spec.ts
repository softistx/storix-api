import { describe, expect, test } from "bun:test";
import { extractionJobId, parseExtractionJobId } from "./extraction";

describe("extraction job ids", () => {
  test("name the workspace and the blob, and read back", () => {
    const job = { workspaceId: "w1", key: "abc.txt" };
    expect(extractionJobId(job)).toBe("w1:abc.txt");
    expect(parseExtractionJobId("w1:abc.txt")).toEqual(job);
  });

  test("an id of another shape names no job", () => {
    expect(parseExtractionJobId("w1")).toBeNull();
    expect(parseExtractionJobId("")).toBeNull();
  });
});
