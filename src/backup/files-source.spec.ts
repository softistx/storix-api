import { describe, expect, test } from "bun:test";
import { type FilesBucket, filesSource } from "./files-source";

// Two pages; `gone` is deleted between the listing and its opening.
function bucketOf(cancelled: string[]): FilesBucket {
  const pages = [
    { items: [{ key: "a", eTag: "1" }, { key: "gone" }], nextCursor: "2" },
    { items: [{ key: "a/thumb", eTag: "2" }] },
  ];
  return {
    list: async ({ cursor } = {}) =>
      pages[cursor ? 1 : 0] as Awaited<ReturnType<FilesBucket["list"]>>,
    open: async ({ key }) =>
      (key === "gone"
        ? undefined
        : {
            stream: new ReadableStream({
              cancel: () => {
                cancelled.push(key);
              },
            }),
          }) as Awaited<ReturnType<FilesBucket["open"]>>,
  };
}

describe("the files bucket as a backup source", () => {
  test("lists every page, with a suffix and the ETag as fingerprint", async () => {
    const cancelled: string[] = [];
    const entries = [];
    for await (const entry of filesSource(bucketOf(cancelled)).entries()) {
      entries.push([entry.name, entry.fingerprint]);
    }
    expect(entries).toEqual([
      ["a.blob", "1"],
      ["a/thumb.blob", "2"],
    ]);
    // A stream nothing read is closed.
    expect(cancelled).toEqual(["a", "a/thumb"]);
  });
});
