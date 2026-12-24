import { describe, expect, test } from "bun:test";
import { familyOf } from "@/modules/nodes/public";
import { TEXT_MIME_TYPES, textKindOf } from "./extraction.rules";

describe("textKindOf", () => {
  test("text and code files are read", () => {
    for (const mime of ["text/plain", "text/markdown", "text/csv", "text/x-c"])
      expect(textKindOf(mime)).toBe("text");
    for (const mime of TEXT_MIME_TYPES) {
      expect(textKindOf(mime)).toBe("text");
      expect(familyOf(mime)).toBe("CODE");
    }
  });

  test("a PDF is read by its text layer", () => {
    expect(textKindOf("application/pdf")).toBe("pdf");
  });

  test("nothing else is", () => {
    for (const mime of [
      "text/rtf",
      "application/rtf",
      "image/png",
      "application/zip",
      "application/octet-stream",
      "application/msword",
    ])
      expect(textKindOf(mime)).toBeNull();
  });
});
