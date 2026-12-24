import { describe, expect, test } from "bun:test";
import { ImageError } from "@softistx/image";
import { smallPdf } from "../../../../test/pdf.fixture";
import { readPdfText } from "./pdf.utils";

describe("the text layer of a PDF", () => {
  test("reads a real PDF, cut at the bytes asked for", async () => {
    const pdf = smallPdf("Facture du client");
    expect(await readPdfText(pdf, { maxBytes: 200_000 })).toEqual({
      text: "Facture du client",
      truncated: false,
    });
    expect(await readPdfText(smallPdf("Facture"), { maxBytes: 4 })).toEqual({
      text: "Fact",
      truncated: true,
    });
  });

  test("answers an empty text for a page without any, and refuses a broken file", async () => {
    expect(await readPdfText(smallPdf(""), { maxBytes: 100 })).toEqual({
      text: "",
      truncated: false,
    });
    const broken = new TextEncoder().encode("%PDF-1.7 x");
    await expect(readPdfText(broken, { maxBytes: 100 })).rejects.toBeInstanceOf(
      ImageError,
    );
  });
});
