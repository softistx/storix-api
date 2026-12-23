import { describe, expect, mock, test } from "bun:test";
import type { Auditor } from "@/core/audit";
import type { BindingDoc } from "@/core/clients";
import { recordClientApp } from "./audit.utils";

describe("recordClientApp", () => {
  test("records the admin, the app and what it may do from now on", async () => {
    const record = mock(async (_event: unknown) => {});
    await recordClientApp(
      {
        auditor: { record } as unknown as Auditor,
        workspaceId: "w1",
        principal: { accountId: "a1", name: "Ada" },
        ip: null,
      },
      "client-app.create",
      {
        id: "b1",
        name: "Shop",
        clientId: "shop",
        status: "ACTIVE",
        scopes: ["FILES_READ", "FILES_WRITE"],
      } as unknown as BindingDoc,
    );
    expect(record.mock.calls[0]?.[0]).toMatchObject({
      action: "client-app.create",
      target: { type: "CLIENT_APP", id: "b1", name: "Shop" },
      meta: { clientId: "shop", scopes: "FILES_READ FILES_WRITE" },
    });
  });
});
