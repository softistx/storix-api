import { describe, expect, mock, test } from "bun:test";
import type { Auditor } from "@/core/audit";
import type { BindingDoc } from "@/core/clients";
import type { TokenRecord } from "../tokens.rules";
import { recordClientApp, recordToken } from "./audit.utils";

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

describe("recordToken", () => {
  test("records the app, subject, folder, mode and origin, nothing else", async () => {
    const record = mock(async (_event: unknown) => {});
    await recordToken(
      {
        auditor: { record } as unknown as Auditor,
        workspaceId: "w1",
        principal: { accountId: "client:c1", name: "Shop" },
        ip: null,
      },
      "access.mint",
      {
        folderId: "f1",
        subject: "visitor-7",
        mode: "UPLOAD",
        origin: "https://a.example",
        bindingId: "b1",
      } as unknown as TokenRecord,
      "Invoices",
    );
    expect(record.mock.calls[0]?.[0]).toMatchObject({
      action: "access.mint",
      actor: { type: "CLIENT" },
      target: { type: "NODE", id: "f1", name: "Invoices" },
      meta: {
        subject: "visitor-7",
        folder: "f1",
        mode: "UPLOAD",
        origin: "https://a.example",
      },
    });
    const [[event]] = record.mock.calls as unknown as [[{ meta: object }]];
    expect(Object.keys(event.meta)).toEqual([
      "subject",
      "folder",
      "mode",
      "origin",
    ]);
  });
});
