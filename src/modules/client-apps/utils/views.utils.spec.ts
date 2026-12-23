import { describe, expect, test } from "bun:test";
import type { BindingDoc } from "@/core/clients";
import { clientAppView } from "./views.utils";

describe("clientAppView", () => {
  test("shows the fields of the schema and no storage field", () => {
    const view = clientAppView({
      id: "b1",
      workspaceId: "w1",
      slot: 3,
      clientId: "shop",
      name: "Shop",
      scopes: ["FILES_READ"],
      allowedOrigins: [],
      status: "ACTIVE",
      rootFolderId: "f1",
      version: 1,
    } as unknown as BindingDoc);
    expect(view).toMatchObject({ id: "b1", clientId: "shop", version: 1 });
    expect(view).not.toHaveProperty("slot");
    expect(view).not.toHaveProperty("workspaceId");
  });
});
