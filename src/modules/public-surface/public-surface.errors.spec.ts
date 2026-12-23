import { describe, expect, test } from "bun:test";
import {
  limitReached,
  persistedOnly,
  unsupportedType,
} from "./public-surface.errors";

describe("the refusals of the public surface", () => {
  test("carry their code and status", () => {
    const made = [persistedOnly(), unsupportedType(), limitReached()];
    expect(
      made.map(({ extensions }) => [extensions["code"], extensions["http"]]),
    ).toEqual([
      ["public.errors.persisted-only", { status: 400 }],
      ["public.errors.unsupported-type", { status: 415 }],
      ["public.errors.limit-reached", { status: 409 }],
    ]);
  });
});
