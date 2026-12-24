import type { ExtractionJob } from "@/queues/extraction";

// What the text of a file is read from (plan §3.10): a text or code file as it
// is, the text layer of a PDF, nothing else.

// The longest text kept per blob, in UTF-8 bytes.
export const MAX_TEXT_BYTES = 200_000;

export type TextKind = "text" | "pdf";

// The code and data types that are not under `text/`.
export const TEXT_MIME_TYPES = [
  "application/json",
  "application/xml",
  "application/javascript",
  "application/typescript",
  "application/x-sh",
  "application/x-yaml",
  "application/yaml",
  "application/sql",
] as const;

export const PDF_MIME_TYPE = "application/pdf";

// Under `text/`, and markup rather than text.
export const UNREAD_TEXT_TYPES = ["text/rtf"] as const;

export function textKindOf(mimeType: string): TextKind | null {
  if (mimeType === PDF_MIME_TYPE) return "pdf";
  if ((UNREAD_TEXT_TYPES as readonly string[]).includes(mimeType)) return null;
  const read =
    mimeType.startsWith("text/") ||
    (TEXT_MIME_TYPES as readonly string[]).includes(mimeType);
  return read ? "text" : null;
}

// The text layer of a PDF, cut at `maxBytes` of UTF-8 on a character.
export type PdfText = (
  bytes: Uint8Array,
  options: { maxBytes: number },
) => Promise<{ text: string; truncated: boolean }>;

// What recording a file needs of the queue: the real one,
// `redis.queues.extraction`, or a spec's.
export interface ExtractionQueue {
  add(job: ExtractionJob, options?: { id?: string }): Promise<unknown>;
}
