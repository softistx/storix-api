import { describe, expect, test } from "bun:test";
import { connection, shown } from "./views.utils";

const file = {
  __typename: "File",
  id: "f",
  parentId: "root",
  status: "READY",
  mimeType: "image/png",
} as never;

describe("shown", () => {
  test("gives the token's folder no parent", () => {
    const folder = { __typename: "Folder", id: "root", parentId: "above" };
    expect(shown(folder as never, "root")).toMatchObject({
      __typename: "PublicFolder",
      parentId: null,
    });
  });

  test("says whether a file has previews", () => {
    expect(shown(file, "root")).toMatchObject({
      __typename: "PublicFile",
      parentId: "root",
      hasPreviews: true,
    });
  });
});

describe("connection", () => {
  test("has a next page only with a cursor", () => {
    expect(connection([1], null).pageInfo.hasNextPage).toBe(false);
    expect(connection([1], "c").pageInfo.hasNextPage).toBe(true);
  });
});
