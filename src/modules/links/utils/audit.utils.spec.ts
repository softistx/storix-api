import { describe, expect, mock, test } from "bun:test";
import { ObjectId } from "mongodb";
import type { Auditor } from "@/core/audit";
import type { LinkDoc } from "../models";
import { recordLink } from "./audit.utils";

describe("recordLink", () => {
  test("records the link's id, never its token, hint or hashes", async () => {
    const record = mock(async () => {});
    const link = {
      id: "l1",
      nodeId: new ObjectId(),
      mode: "VIEW",
      tokenHash: "the-token-hash",
      passwordHash: "the-password-hash",
      hint: "wxyz",
      expiresAt: new Date("2030-01-01T00:00:00Z"),
    } as unknown as LinkDoc;
    await recordLink(
      {
        workspaceId: "w1",
        actor: { type: "MEMBER", id: "a1", label: "Ada" },
        ip: null,
        auditor: { record } as unknown as Auditor,
      },
      "link.create",
      { name: "Plans", type: "FOLDER" },
      link,
    );
    const event = JSON.stringify(record.mock.calls[0]);
    expect(event).toContain("link.create");
    expect(event).toContain('"protected":"true"');
    expect(event).not.toContain("-hash");
    expect(event).not.toContain("wxyz");
  });
});
