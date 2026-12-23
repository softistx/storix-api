import { describe, expect, test } from "bun:test";
import { joinInput } from "./join.utils";

const accepted = {
  scope: "w1",
  role: "ADMIN",
  accountId: "a1",
  invitedBy: "a0",
};

describe("joinInput", () => {
  test("the row is made by the inviter", () => {
    expect(joinInput(accepted)).toEqual({
      workspaceId: "w1",
      accountId: "a1",
      role: "ADMIN",
      actorId: "a0",
    });
  });

  test("by the person themselves when the system issued it", () => {
    expect(joinInput({ ...accepted, invitedBy: null }).actorId).toBe("a1");
  });

  test("a role the workspace does not have is a bug", () => {
    expect(() => joinInput({ ...accepted, role: "EDITOR" })).toThrow(
      "unknown role",
    );
  });
});
