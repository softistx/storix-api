import { describe, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { noticeOf, preferenceOf } from "./legacy-rows.utils";

const workspaceId = new ObjectId();
const createdAt = new Date("2026-01-02T03:04:05Z");

describe("the old rows", () => {
  test("a share keeps its id, date and unread state", () => {
    const _id = new ObjectId();
    const nodeId = new ObjectId();
    const notice = noticeOf(
      {
        _id,
        accountId: "a1",
        workspaceId,
        kind: "SHARED",
        actorId: "a2",
        nodeId,
        nodeName: "Plan",
        role: "EDITOR",
        percent: null,
        readAt: null,
        createdAt,
      },
      { seq: new ObjectId(), workspace: "Team", actor: "Ann" },
    );

    expect(notice).toMatchObject({
      _id: _id.toHexString(),
      iss: "storix",
      sub: "a1",
      type: "share",
      ref: nodeId.toHexString(),
      readAt: null,
      createdAt,
    });
    expect(notice.data).toEqual({
      workspaceId: workspaceId.toHexString(),
      workspace: "Team",
      actorId: "a2",
      actor: "Ann",
      nodeId: nodeId.toHexString(),
      node: "Plan",
      role: "EDITOR",
    });
  });

  test("a quota threshold is about its workspace and keeps its read date", () => {
    const notice = noticeOf(
      {
        _id: new ObjectId(),
        accountId: "a1",
        workspaceId,
        kind: "QUOTA_THRESHOLD",
        percent: 85,
        readAt: createdAt,
        createdAt,
      },
      { seq: new ObjectId() },
    );

    expect(notice).toMatchObject({
      type: "quota",
      ref: workspaceId.toHexString(),
      readAt: createdAt,
      data: { workspaceId: workspaceId.toHexString(), percent: 85 },
    });
  });

  test("mails turned off are off for every type", () => {
    expect(preferenceOf({ accountId: "a1" })).toMatchObject({
      _id: '["storix","a1"]',
      showPreviews: false,
      overrides: {
        "t:share": { mail: false },
        "t:role-changed": { mail: false },
        "t:quota": { mail: false },
      },
    });
  });
});
