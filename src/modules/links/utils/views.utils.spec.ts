import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import type { NodeDoc } from "@/modules/nodes/public";
import type { LinkDoc } from "../models";
import { dropLimitsView, linkNodeView, linkView } from "./views.utils";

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

describe("linkNodeView", () => {
  const node = {
    id: "n1",
    name: "Plans",
    ancestors: [],
    updatedAt: new Date("2030-01-01T00:00:00Z"),
    ownerId: "a1",
    tags: ["team"],
  };

  test("a folder has no file fields, and nobody's name", () => {
    const view = linkNodeView({
      ...node,
      type: "FOLDER",
    } as unknown as NodeDoc);
    expect(view.key).toBeNull();
    expect(view.size).toBeNull();
    expect(Object.keys(view)).not.toContain("ownerId");
    expect(Object.keys(view)).not.toContain("tags");
  });

  test("a file carries the keys its bytes are served by", () => {
    const view = linkNodeView({
      ...node,
      type: "FILE",
      blobKey: "blob",
      size: 3,
    } as unknown as NodeDoc);
    expect([view.key, view.cropsKey, view.size]).toEqual(["blob", "blob", 3]);
  });
});

describe("dropLimitsView", () => {
  test("gives the caps a form needs and nothing the link received", () => {
    const link = { maxFiles: 3, received: { files: 2, bytes: 9 } };
    expect(dropLimitsView(link as LinkDoc)).toEqual({
      maxFiles: 3,
      maxBytes: null,
      accept: [],
      maxFileBytes: 95 * 1024 * 1024,
    });
  });
});
