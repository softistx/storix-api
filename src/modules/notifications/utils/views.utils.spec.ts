import { describe, expect, test } from "bun:test";
import { changeOf, connectionView, preferencesView } from "./views.utils";

describe("the views of the notices", () => {
  const page = {
    items: [{ id: "n1" }],
    pageInfo: { hasNextPage: false, endCursor: "n1" },
    unreadCount: 1,
    seenUpTo: null,
  } as never;
  const nodeOf = (data: Record<string, unknown>) =>
    connectionView(page, new Map([["n1", data as never]])).edges[0]?.node;

  test("a page is a connection whose cursors are the ids", () => {
    const view = connectionView(page, new Map());
    expect(view.edges[0]?.cursor).toBe("n1");
    expect(view.unreadCount).toBe(1);
  });

  test("a notice carries the workspace and the node of its data", () => {
    expect(
      nodeOf({ workspaceId: "w1", workspace: "Team", nodeId: "f1", node: "A" }),
    ).toMatchObject({
      id: "n1",
      workspaceId: "w1",
      workspaceName: "Team",
      nodeId: "f1",
      nodeName: "A",
    });
  });

  test("what is missing or not a string is null", () => {
    expect(nodeOf({ workspaceId: 3 })).toMatchObject({
      workspaceId: null,
      workspaceName: null,
      nodeId: null,
      nodeName: null,
    });
  });

  test("the preferences are one row per type and channel", () => {
    const view = preferencesView({
      value: { share: { inApp: true, push: true, mail: false } },
      showPreviews: false,
      push: { available: false, publicKey: null, kid: null },
    } as never);
    expect(view.preferences).toHaveLength(12);
    expect(view.preferences[2]).toEqual({
      type: "share",
      channel: "MAIL",
      enabled: false,
    });
  });

  test("an update's rows are grouped by type; an unknown type refuses", () => {
    expect(
      changeOf([
        { type: "share", channel: "MAIL", enabled: false },
        { type: "share", channel: "IN_APP", enabled: true },
      ]),
    ).toEqual({ share: { mail: false, inApp: true } });
    expect(
      changeOf([{ type: "nope", channel: "MAIL", enabled: false }]),
    ).toBeUndefined();
  });
});
