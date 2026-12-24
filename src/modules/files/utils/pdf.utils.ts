import { extractPdfText } from "@softistx/image/pdf";
import { FILES_MAX_BYTES } from "@/core/storage";
import type { PdfText } from "../rules/extraction.rules";

// Under the job's own timeout (src/queues/extraction.ts): a PDF that takes too
// long is given up on and retried.
export const PDF_TEXT_TIMEOUT_MS = 90_000;

// The text layer of a PDF (@softistx/image on pdfjs). A scan answers an empty
// text, a damaged or protected file throws `ImageError`. `maxBytes` is the
// longest text kept; the file itself may be as large as any upload.
export const readPdfText: PdfText = async (bytes, { maxBytes }) => {
  const { text, truncated } = await extractPdfText(bytes, {
    maxTextBytes: maxBytes,
    maxBytes: FILES_MAX_BYTES,
    signal: AbortSignal.timeout(PDF_TEXT_TIMEOUT_MS),
  });
  return { text, truncated };
};
