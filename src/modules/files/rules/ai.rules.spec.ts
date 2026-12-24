import { describe, expect, test } from "bun:test";
import { AiError } from "@softistx/ai-core";
import { aiKindOf, insightSchema, isPermanentAiError } from "./ai.rules";

describe("the AI rules", () => {
  test("only pictures and PDFs can be sent", () => {
    expect(aiKindOf("image/png")).toBe("image");
    expect(aiKindOf("application/pdf")).toBe("pdf");
    expect(aiKindOf("image/svg+xml")).toBeNull();
    expect(aiKindOf("text/plain")).toBeNull();
  });

  test("a wrong answer or request is never retried", () => {
    const failed = (code: AiError["code"]) => new AiError(code, "x");
    expect(isPermanentAiError(failed("INVALID_OUTPUT"))).toBe(true);
    expect(isPermanentAiError(failed("INVALID_REQUEST"))).toBe(true);
    expect(isPermanentAiError(failed("RATE_LIMITED"))).toBe(false);
    expect(isPermanentAiError(new Error("network"))).toBe(false);
  });

  test("a long answer passes the schema, to be cut after", () => {
    const long = {
      tags: [],
      text: "",
      language: "",
      description: "d".repeat(999),
    };
    expect(insightSchema.safeParse(long).success).toBe(true);
    expect(insightSchema.safeParse({ tags: "no" }).success).toBe(false);
  });
});
