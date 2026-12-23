import { describe, expect, test } from "bun:test";
import { acceptList, accepts, capPassed, dropIssues } from "./drop.rules";

const folder = { mode: "DROP", nodeType: "FOLDER" } as const;

describe("dropIssues", () => {
  test("takes a folder with caps and types", () => {
    const options = { maxFiles: 2, maxBytes: 10, accept: ["image/*"] };
    expect(dropIssues(folder, options)).toEqual([]);
  });

  test("refuses a file, a download cap and a malformed type", () => {
    expect(
      dropIssues(
        { mode: "DROP", nodeType: "FILE" },
        { maxDownloads: 1, maxBytes: 1.5, accept: ["*/*"] },
      ),
    ).toEqual(["mode", "maxDownloads", "maxBytes", "accept"]);
  });

  test("refuses every cap on a view link", () => {
    expect(
      dropIssues(
        { mode: "VIEW", nodeType: "FOLDER" },
        { maxFiles: 1, maxBytes: 1, accept: ["text/plain"] },
      ),
    ).toEqual(["maxFiles", "maxBytes", "accept"]);
  });
});

describe("accepts", () => {
  const sniffable = (type: string) => type === "image/png";

  test("takes any type when the list is empty", () => {
    expect(accepts([], "text/plain", sniffable)).toBe(true);
  });

  test("takes an exact type, and a family only of checked types", () => {
    expect(accepts(["text/plain"], "text/plain", sniffable)).toBe(true);
    expect(accepts(["image/*"], "image/png", sniffable)).toBe(true);
    expect(accepts(["image/*"], "image/x-made-up", sniffable)).toBe(false);
    expect(accepts(["image/*"], "text/plain", sniffable)).toBe(false);
  });

  test("lowers and dedupes the list", () => {
    expect(acceptList([" Image/PNG", "image/png"])).toEqual(["image/png"]);
    expect(acceptList(null)).toEqual([]);
  });
});

describe("capPassed", () => {
  const link = { maxFiles: 2, maxBytes: 10, received: { files: 1, bytes: 6 } };

  test("passes up to the caps and refuses past them", () => {
    expect(capPassed(link, 4)).toBeNull();
    expect(capPassed(link, 5)).toBe("bytes");
    expect(capPassed({ ...link, maxFiles: 1 }, 1)).toBe("files");
    expect(capPassed({}, 1_000_000)).toBeNull();
  });
});
