import { readFileSync } from "node:fs";
import { anthropic } from "@softistx/ai-anthropic";
import type { ModelAdapter } from "@softistx/ai-core";
import { ollama } from "@softistx/ai-ollama";
import { env } from "./env";

export interface AiConfig {
  provider: "anthropic" | "ollama";
  model: string;
  adapter: ModelAdapter;
}

export interface AiEnv {
  AI_PROVIDER?: "anthropic" | "ollama" | undefined;
  AI_MODEL?: string | undefined;
  ANTHROPIC_API_KEY_FILE?: string | undefined;
  OLLAMA_BASE_URL?: string | undefined;
}

const missing = (name: string, provider: string) =>
  new Error(`AI_PROVIDER=${provider} needs ${name}`);

// The key of the file. An error names the variable, never the path's content.
function keyOf(file: string, read: (path: string) => string): string {
  let key: string;
  try {
    key = read(file).trim();
  } catch {
    throw new Error("ANTHROPIC_API_KEY_FILE cannot be read");
  }
  if (!key || /\s/.test(key)) {
    throw new Error("ANTHROPIC_API_KEY_FILE does not hold a key");
  }
  return key;
}

// The configured provider, `undefined` without AI_PROVIDER. Throws on a
// half-configured one, so the process refuses to start.
export function aiConfigOf(
  settings: AiEnv,
  read: (path: string) => string = (path) => readFileSync(path, "utf8"),
): AiConfig | undefined {
  const provider = settings.AI_PROVIDER;
  if (!provider) return undefined;
  const model = settings.AI_MODEL;
  if (!model) throw missing("AI_MODEL", provider);
  if (provider === "ollama") {
    const baseUrl = settings.OLLAMA_BASE_URL;
    if (!baseUrl) throw missing("OLLAMA_BASE_URL", provider);
    return { provider, model, adapter: ollama({ model, baseUrl }) };
  }
  const file = settings.ANTHROPIC_API_KEY_FILE;
  if (!file) throw missing("ANTHROPIC_API_KEY_FILE", provider);
  const apiKey = keyOf(file, read);
  // No retry inside the adapter: the queue retries, once per attempt.
  return {
    provider,
    model,
    adapter: anthropic({ apiKey, model, maxRetries: 0 }),
  };
}

export const serverAi = (): AiConfig | undefined => aiConfigOf(env);
