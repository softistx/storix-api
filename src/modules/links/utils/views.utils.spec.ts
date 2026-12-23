import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import type { LinkDoc } from "../models";
import { linkView } from "./views.utils";

describe("linkView", () => {
  test("carries no token hash and no password hash", () => {
    const at = new Date("2030-01-01T00:00:00Z");
    const view = linkView(
      {
        id: "l1",
        nodeId: new ObjectId(),
        mode: "VIEW",
        tokenHash: "the-token-hash",
        passwordHash: "the-password-hash",
        hint: "abcd",
        label: null,
        expiresAt: at,
        revokedAt: null,
        maxDownloads: null,
        downloads: 0,
        lastUsedAt: null,
        createdBy: "a1",
        createdAt: at,
      } as unknown as LinkDoc,
      new Date("2029-01-01T00:00:00Z"),
    );
    expect(view.status).toBe("ACTIVE");
    expect(view.hasPassword).toBe(true);
    expect(JSON.stringify(view)).not.toContain("-hash");
  });
});
