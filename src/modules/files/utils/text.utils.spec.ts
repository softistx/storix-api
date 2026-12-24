import { describe, expect, test } from "bun:test";
import { MAX_TEXT_BYTES } from "../rules/extraction.rules";
import { capText, readHead, textOf, textResult } from "./text.utils";

const utf8 = (text: string) => new TextEncoder().encode(text);

describe("textOf", () => {
  test("reads UTF-8, its byte order mark left out, accents composed", () => {
    expect(textOf(utf8("\uFEFFre\u0301sume\u0301"), true)).toEqual({
      status: "extracted",
      text: "résumé",
      truncated: false,
    });
  });

  test("reads UTF-16 of either order", () => {
    const little = new Uint8Array([0xff, 0xfe, 0x68, 0, 0x69, 0]);
    const big = new Uint8Array([0xfe, 0xff, 0, 0x68, 0, 0x69]);
    expect(textOf(little, true).text).toBe("hi");
    expect(textOf(big, true).text).toBe("hi");
  });

  test("binary content under a text type holds nothing", () => {
    expect(textOf(new Uint8Array([0x89, 0x50, 0xff, 0x00]), true).status).toBe(
      "none",
    );
    expect(textOf(utf8("a\u0000b"), true).status).toBe("none");
  });

  test("an empty or blank file holds nothing", () => {
    expect(textOf(new Uint8Array(), true).status).toBe("none");
    expect(textOf(utf8(" \n\t"), true).status).toBe("none");
  });

  test("a head that ends inside a character leaves it out", () => {
    const bytes = utf8("abé").subarray(0, 3);
    expect(textOf(bytes, false)).toEqual({
      status: "extracted",
      text: "ab",
      truncated: true,
    });
    expect(textOf(bytes, true).status).toBe("none");
  });

  test("the cap never cuts a character", () => {
    const text = `${"a".repeat(MAX_TEXT_BYTES - 1)}é and more`;
    const kept = textResult(text, false);
    expect(kept.text).toBe("a".repeat(MAX_TEXT_BYTES - 1));
    expect(kept.truncated).toBe(true);
    expect(capText("a😀", 4)).toEqual({ text: "a", truncated: true });
    expect(capText("a😀", 5)).toEqual({ text: "a😀", truncated: false });
  });
});

describe("readHead", () => {
  const stream = (parts: string[], cancelled: string[] = []) => {
    let next = 0;
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        const part = parts[next++];
        if (part === undefined) controller.close();
        else controller.enqueue(utf8(part));
      },
      cancel() {
        cancelled.push("yes");
      },
    });
  };

  test("a short stream is read whole", async () => {
    const head = await readHead(stream(["ab", "cd"]), 10);
    expect(new TextDecoder().decode(head.bytes)).toBe("abcd");
    expect(head.complete).toBe(true);
  });

  test("a long one is cut and the rest is not downloaded", async () => {
    const cancelled: string[] = [];
    const head = await readHead(stream(["abc", "def", "ghi"], cancelled), 4);
    expect(new TextDecoder().decode(head.bytes)).toBe("abcd");
    expect(head.complete).toBe(false);
    expect(cancelled).toEqual(["yes"]);
  });
});
