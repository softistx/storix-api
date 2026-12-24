import { z } from "zod";

// The AI settings of the env schema (src/config/env.ts spreads them in). An
// empty value is unset; src/config/ai.ts refuses a half-configured provider.
const unsetIfEmpty = z
  .string()
  .transform((value) => value || undefined)
  .optional();

export const aiEnv = () => ({
  // AI_PROVIDER: `anthropic` or `ollama`. Unset: no AI, nothing is ever sent.
  AI_PROVIDER: z
    .string()
    .transform((value) => value || undefined)
    .pipe(z.enum(["anthropic", "ollama"]).optional())
    .optional(),
  // AI_MODEL: the provider's model name, required with a provider. It must read
  // pictures and call tools.
  AI_MODEL: unsetIfEmpty,
  // ANTHROPIC_API_KEY_FILE: the file holding the Anthropic key (a mounted
  // secret). The key itself is never an environment variable.
  ANTHROPIC_API_KEY_FILE: unsetIfEmpty,
  // OLLAMA_BASE_URL: the Ollama server, required with `ollama`.
  OLLAMA_BASE_URL: z
    .string()
    .transform((value) => value || undefined)
    .pipe(z.url({ protocol: /^https?$/ }).optional())
    .optional(),
});
