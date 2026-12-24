import { describe, expect, test } from "bun:test";
import { type AiEnv, aiConfigOf } from "./ai";
import { aiEnv } from "./ai-env";

const read = () => "test-key\n";
const anthropicEnv: AiEnv = {
  AI_PROVIDER: "anthropic",
  AI_MODEL: "a-model",
  ANTHROPIC_API_KEY_FILE: "/run/secrets/key",
};

describe("the AI configuration", () => {
  test("no provider: no AI", () => {
    expect(aiConfigOf({})).toBeUndefined();
    expect(aiConfigOf({ AI_MODEL: "a-model" })).toBeUndefined();
  });

  test("anthropic reads its key from the file", () => {
    expect(aiConfigOf(anthropicEnv, read)).toMatchObject({
      provider: "anthropic",
      model: "a-model",
    });
  });

  test("ollama needs its server", () => {
    const settings: AiEnv = { AI_PROVIDER: "ollama", AI_MODEL: "m" };
    expect(() => aiConfigOf(settings)).toThrow("OLLAMA_BASE_URL");
    expect(
      aiConfigOf({ ...settings, OLLAMA_BASE_URL: "http://ollama:11434" }),
    ).toMatchObject({ provider: "ollama", model: "m" });
  });

  test("half a provider refuses to start, naming no value", () => {
    const without = (name: keyof AiEnv) => () =>
      aiConfigOf({ ...anthropicEnv, [name]: undefined }, read);
    expect(without("AI_MODEL")).toThrow("needs AI_MODEL");
    expect(without("ANTHROPIC_API_KEY_FILE")).toThrow("needs ANTHROPIC");
    expect(() => aiConfigOf(anthropicEnv, () => "")).toThrow("hold a key");
    expect(() =>
      aiConfigOf(anthropicEnv, () => {
        throw new Error("/run/secrets/key missing");
      }),
    ).toThrow(/^ANTHROPIC_API_KEY_FILE cannot be read$/);
  });

  test("an empty variable is unset, an unknown provider refused", () => {
    const shape = aiEnv();
    expect(shape.AI_PROVIDER.parse("")).toBeUndefined();
    expect(shape.AI_MODEL.parse("")).toBeUndefined();
    expect(shape.OLLAMA_BASE_URL.parse("")).toBeUndefined();
    expect(shape.AI_PROVIDER.safeParse("other").success).toBe(false);
    expect(shape.OLLAMA_BASE_URL.safeParse("file:///x").success).toBe(false);
  });
});
