import {
  MAX_AI_TAG_LENGTH,
  MAX_AI_TAGS,
  MAX_DESCRIPTION_LENGTH,
  MAX_LANGUAGE_LENGTH,
  type RawInsight,
} from "../rules/ai.rules";
import { MAX_TEXT_BYTES } from "../rules/extraction.rules";

// A model's answer is untrusted data. It is only ever stored and compared as
// plain text: control and format characters (bidi overrides, zero width) are
// dropped, spaces collapsed and every length cut.
export interface Insight {
  tags: string[];
  text: string;
  language: string;
  description: string;
}

const cut = (value: string, max: number) =>
  Array.from(value).slice(0, max).join("").trim();

const oneLine = (value: string, max: number) =>
  cut(
    value
      .slice(0, max * 8)
      .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
      .trim(),
    max,
  );

const folded = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function tagsOf(raw: readonly string[]): string[] {
  const kept = new Map<string, string>();
  for (const value of raw) {
    const tag = oneLine(value, MAX_AI_TAG_LENGTH);
    if (tag && !kept.has(folded(tag))) kept.set(folded(tag), tag);
    if (kept.size === MAX_AI_TAGS) break;
  }
  return [...kept.values()];
}

// The OCR text keeps its lines.
const linesOf = (value: string) =>
  value
    .slice(0, MAX_TEXT_BYTES)
    .replace(/[\p{Cf}]+/gu, "")
    .replace(/(?:(?!\n)[\p{Cc}\s])+/gu, " ")
    .replace(/ ?\n[\n ]*/g, "\n")
    .trim();

export const sanitisedInsight = (raw: RawInsight): Insight => ({
  tags: tagsOf(raw.tags),
  text: linesOf(raw.text),
  language: oneLine(raw.language, MAX_LANGUAGE_LENGTH),
  description: oneLine(raw.description, MAX_DESCRIPTION_LENGTH),
});

// The budget's periods: UTC calendar months.
export const monthOf = (now: Date): string => now.toISOString().slice(0, 7);

export const nextMonthOf = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
