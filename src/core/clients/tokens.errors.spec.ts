import { describe, expect, test } from "bun:test";
import {
  originNotAllowed,
  scopedTokens,
  tokenClientInactive,
  tokenInvalid,
  tokenOutsideFolder,
  tokensUnavailable,
  tokenWrongMode,
  tokenWrongOrigin,
} from "./tokens.errors";

describe("token errors", () => {
  test("each refusal has its own code and status", () => {
    const refusals = [
      [tokenInvalid(), "invalid", 401],
      [tokenWrongOrigin(), "origin", 403],
      [originNotAllowed(), "origin", 400],
      [tokenWrongMode(), "mode", 403],
      [tokenOutsideFolder(), "outside-folder", 403],
      [tokenClientInactive(), "client-inactive", 403],
      [tokensUnavailable(), "unavailable", 503],
    ] as const;
    for (const [error, slug, status] of refusals) {
      expect(error.extensions).toMatchObject({
        code: `tokens.errors.${slug}`,
        http: { status },
      });
    }
    expect([...scopedTokens]).toHaveLength(6);
  });
});
