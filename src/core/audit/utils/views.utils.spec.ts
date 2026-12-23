import { describe, expect, test } from "bun:test";
import type { AuditDoc } from "../services/audit.service";
import { view } from "./views.utils";

describe("audit view", () => {
  test("keeps the API's fields of an event", () => {
    const fields = {
      id: "e",
      at: new Date(),
      actor: { id: "a" },
      action: "workspace.create",
      target: { id: "t" },
      ipHash: "h",
      meta: { slug: "s" },
    };
    const event = { ...fields, internal: true } as unknown as AuditDoc;
    expect(view(event)).toEqual(fields as never);
  });
});
