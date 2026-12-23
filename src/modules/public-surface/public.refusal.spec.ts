import { describe, expect, test } from "bun:test";
import { refusalOf } from "./public.refusal";
import { persistedOnly } from "./public-surface.errors";

describe("refusalOf", () => {
  test("words a refusal with its status", () => {
    const answer = refusalOf(persistedOnly());
    expect(answer.status).toBe(400);
    expect(JSON.stringify(answer.body)).toContain(
      "public.errors.persisted-only",
    );
  });

  test("throws anything else on", () => {
    expect(() => refusalOf(new Error("boom"))).toThrow("boom");
  });
});
