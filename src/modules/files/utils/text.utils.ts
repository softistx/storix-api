import { MAX_TEXT_BYTES } from "../rules/extraction.rules";

// The bytes of a text file, decoded and cut. It reads no collection.

// Enough for the cap in either encoding, and one character more.
export const TEXT_READ_BYTES = MAX_TEXT_BYTES * 2 + 4;

export interface Extracted {
  status: "extracted" | "none";
  text: string;
  truncated: boolean;
}

export const NOTHING: Extracted = {
  status: "none",
  text: "",
  truncated: false,
};

// The text within `maxBytes` of UTF-8: `encodeInto` never splits a character.
export function capText(text: string, maxBytes = MAX_TEXT_BYTES) {
  const into = new Uint8Array(maxBytes);
  const { read } = new TextEncoder().encodeInto(text, into);
  return { text: text.slice(0, read), truncated: read < text.length };
}

// UTF-16 with its byte order mark, else UTF-8; `null` for bytes that are
// neither. `complete` false: the bytes stop short of the end of the file, so a
// last character cut in two is left out instead of refused.
function decode(bytes: Uint8Array, complete: boolean): string | null {
  const [first, second] = bytes;
  const big = first === 0xfe && second === 0xff;
  try {
    if (big || (first === 0xff && second === 0xfe)) {
      const units = bytes.slice(0, bytes.length - (bytes.length % 2));
      if (big) Buffer.from(units.buffer).swap16();
      return new TextDecoder("utf-16le").decode(units);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes, {
      stream: !complete,
    });
  } catch {
    return null;
  }
}

// What is kept of extracted text: normalised as names are, cut, and `none`
// when it holds nothing.
export function textResult(text: string, truncated: boolean): Extracted {
  const cut = capText(text.normalize("NFC"));
  if (cut.text.trim() === "") return NOTHING;
  return {
    status: "extracted",
    text: cut.text,
    truncated: truncated || cut.truncated,
  };
}

// A file that is not text (bad encoding, a NUL byte) has nothing to read.
export function textOf(bytes: Uint8Array, complete: boolean): Extracted {
  const text = decode(bytes, complete);
  if (text === null || text.includes("\u0000")) return NOTHING;
  return textResult(text, !complete);
}

// The first `max` bytes of a stream, and whether that is all of it. The rest
// is never downloaded.
export async function readHead(
  stream: ReadableStream<Uint8Array>,
  max: number,
): Promise<{ bytes: Uint8Array; complete: boolean }> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  let complete = false;
  while (length <= max) {
    const { done, value } = await reader.read();
    if (done) {
      complete = true;
      break;
    }
    chunks.push(value);
    length += value.length;
  }
  if (!complete) await reader.cancel().catch(() => {});
  const bytes = new Uint8Array(
    await new Blob(chunks as Uint8Array<ArrayBuffer>[]).arrayBuffer(),
  );
  return bytes.length > max
    ? { bytes: bytes.subarray(0, max), complete: false }
    : { bytes, complete };
}
