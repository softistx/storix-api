import { describe, expect, test } from "bun:test";
import type { Context } from "@/http/context";
import { LINK_GRANT_HEADER, visitorOf } from "./links.visitor.support";

const ctxOf = (headers: Record<string, string>, ip?: string) =>
  ({
    ip,
    request: new Request("http://spec/graphql", { headers }),
  }) as unknown as Context;

describe("visitorOf", () => {
  test("reads the grant header and the address", () => {
    const ctx = ctxOf({ [LINK_GRANT_HEADER]: "g" }, "192.0.2.1");
    expect(visitorOf(ctx, "t")).toEqual({
      token: "t",
      ip: "192.0.2.1",
      grant: "g",
    });
  });

  test("without either, one shared address and no grant", () => {
    expect(visitorOf(ctxOf({}), "t")).toEqual({
      token: "t",
      ip: "unknown",
      grant: null,
    });
  });
});
