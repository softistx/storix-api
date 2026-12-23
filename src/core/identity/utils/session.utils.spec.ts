import { describe, expect, test } from "bun:test";
import type { Context } from "@/http/context";
import type { Principal } from "../identity.port";
import { requireSession } from "./session.utils";

const ctx = (viewer: Principal | null) => ({ viewer }) as Context;

describe("requireSession", () => {
  test("answers the signed-in person", () => {
    const viewer = { accountId: "a1" } as Principal;

    expect(requireSession(ctx(viewer))).toBe(viewer);
  });

  test("an anonymous request is a 401", () => {
    expect(() => requireSession(ctx(null))).toThrow(
      expect.objectContaining({
        extensions: expect.objectContaining({
          code: "auth.errors.unauthenticated",
        }),
      }),
    );
  });
});
