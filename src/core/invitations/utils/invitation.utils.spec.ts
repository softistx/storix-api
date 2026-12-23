import { describe, expect, test } from "bun:test";
import { invitationOf } from "./invitation.utils";

const invitation = { id: "i", scope: "w", email: "a@b.co", role: "VIEWER" };

describe("invitationOf", () => {
  test("reads an issue answer and a revoke answer", () => {
    expect(invitationOf({ invitation, code: "c" })).toEqual(invitation);
    expect(invitationOf(invitation)).toEqual(invitation);
  });

  test("is null for anything else", () => {
    for (const answer of [null, undefined, "x", {}, { invitation: 1 }]) {
      expect(invitationOf(answer)).toBeNull();
    }
  });
});
