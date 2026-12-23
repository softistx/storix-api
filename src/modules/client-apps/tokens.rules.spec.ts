import { describe, expect, test } from "bun:test";
import {
  bindingRefusal,
  isInside,
  modeAllows,
  type TokenBinding,
  tokenEnding,
  tokenLimits,
} from "./tokens.rules";

const A = "https://a.example";
const B = "https://b.example";
const now = new Date("2027-01-03T00:00:00Z");

const binding = (extra: Partial<TokenBinding> = {}): TokenBinding => ({
  status: "ACTIVE",
  scopes: ["TOKENS_MINT"],
  allowedOrigins: [A, B],
  tokenEpoch: 0,
  tokensEndedBefore: 0,
  endedOrigins: [],
  ...extra,
});
const record = { epoch: 0, origin: A };

describe("bindingRefusal", () => {
  test("accepts a live binding and the token's own origin", () => {
    expect(bindingRefusal(binding(), record, A)).toBeNull();
  });

  test("refuses a gone, disabled or scopeless app", () => {
    for (const gone of [
      null,
      binding({ status: "DISABLED" }),
      binding({ status: "REVOKED" }),
      binding({ scopes: ["FILES_READ"] }),
    ]) {
      expect(bindingRefusal(gone, record, A)).toBe("client-inactive");
    }
  });

  test("refuses another origin, even one of the app's", () => {
    expect(bindingRefusal(binding(), record, B)).toBe("origin");
    const narrowed = binding({ allowedOrigins: [B] });
    expect(bindingRefusal(narrowed, record, A)).toBe("origin");
  });

  test("keeps an ended token refused once the app is as before", () => {
    const enabled = binding({ tokenEpoch: 1, tokensEndedBefore: 1 });
    expect(bindingRefusal(enabled, record, A)).toBe("invalid");
    const readded = binding({
      endedOrigins: [{ origin: A, epoch: 1, at: now }],
    });
    expect(bindingRefusal(readded, record, A)).toBe("invalid");
    expect(bindingRefusal(readded, { epoch: 1, origin: A }, A)).toBeNull();
    expect(bindingRefusal(readded, { epoch: 0, origin: B }, B)).toBeNull();
  });
});

describe("tokenEnding", () => {
  test("ends nothing on a rename, a kept scope or an added origin", () => {
    expect(tokenEnding(binding(), {}, now)).toBeNull();
    expect(
      tokenEnding(
        binding(),
        { enabled: true, scopes: ["TOKENS_MINT"], allowedOrigins: [A, B] },
        now,
      ),
    ).toBeNull();
    const without = binding({ scopes: ["FILES_READ"] });
    expect(tokenEnding(without, { scopes: ["FILES_WRITE"] }, now)).toBeNull();
  });

  test("ends every token on disabling or removing the scope", () => {
    for (const changes of [
      { enabled: false },
      { scopes: ["FILES_READ" as const] },
    ]) {
      const ending = tokenEnding(binding({ tokenEpoch: 4 }), changes, now);
      expect(ending?.origins).toBeUndefined();
      expect(ending?.set.tokenEpoch).toBe(5);
      expect(ending?.set.tokensEndedBefore).toBe(5);
    }
  });

  test("ends a removed origin's tokens and forgets old cuts", () => {
    const old = { origin: B, epoch: 1, at: new Date("2027-01-01T00:00:00Z") };
    const ending = tokenEnding(
      binding({ tokenEpoch: 1, endedOrigins: [old] }),
      { allowedOrigins: [B] },
      now,
    );
    expect(ending?.origins).toEqual([A]);
    expect(ending?.set).toEqual({
      tokenEpoch: 2,
      tokensEndedBefore: 0,
      endedOrigins: [{ origin: A, epoch: 2, at: now }],
    });
  });
});

describe("modes and folders", () => {
  test("an upload token reads too; a read token only reads", () => {
    expect(modeAllows("UPLOAD", "READ")).toBe(true);
    expect(modeAllows("UPLOAD", "UPLOAD")).toBe(true);
    expect(modeAllows("READ", "READ")).toBe(true);
    expect(modeAllows("READ", "UPLOAD")).toBe(false);
  });

  test("inside is the folder or one of its descendants", () => {
    expect(isInside({ id: "f", ancestors: [] }, "f")).toBe(true);
    expect(isInside({ id: "x", ancestors: ["r", "f"] }, "f")).toBe(true);
    expect(isInside({ id: "r", ancestors: [] }, "f")).toBe(false);
  });
});

describe("tokenLimits", () => {
  test("keeps the accept list lower-cased once, and the limits", () => {
    expect(
      tokenLimits({ accept: ["Image/*", "image/*"], maxBytes: 10 }),
    ).toEqual({
      limits: { accept: ["image/*"], maxBytes: 10, maxFiles: null },
      invalid: [],
    });
  });

  test("names the inputs that cannot be kept", () => {
    expect(tokenLimits({ accept: ["images"], maxBytes: 1.5 }).invalid).toEqual([
      "accept",
      "maxBytes",
    ]);
  });
});
