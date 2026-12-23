import { describe, expect, test } from "bun:test";
import type { InvitationRecord } from "@softistx/janus";
import {
  codeHash,
  isUnjoinedClaim,
  JOIN_GRACE_MS,
  joinOf,
  viewOf,
} from "./invitations.utils";

const NOW = new Date("2030-01-10T12:00:00.000Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const record = (over: Partial<InvitationRecord> = {}) =>
  ({
    id: "i1",
    scope: "w1",
    email: "ada@example.com",
    name: "Ada",
    role: "ADMIN",
    invitedBy: "a0",
    status: "accepted",
    acceptedBy: "a1",
    updatedAt: ago(JOIN_GRACE_MS),
    expiresAt: new Date(NOW.getTime() + 1),
    ...over,
  }) as InvitationRecord;

describe("isUnjoinedClaim", () => {
  test("its account, once the claim is old enough and not lapsed", () => {
    expect(isUnjoinedClaim(record(), "a1", NOW)).toBe(true);
  });

  test("not another account, a young claim, a lapsed or a pending one", () => {
    expect(isUnjoinedClaim(record(), "a2", NOW)).toBe(false);
    for (const over of [
      { updatedAt: ago(JOIN_GRACE_MS - 1) },
      { expiresAt: NOW },
      { status: "pending" as const },
    ])
      expect(isUnjoinedClaim(record(over), "a1", NOW)).toBe(false);
  });
});

describe("what a record says", () => {
  test("the join it asks for", () => {
    expect(joinOf(record(), "a1")).toEqual({
      scope: "w1",
      role: "ADMIN",
      accountId: "a1",
      invitedBy: "a0",
    });
  });

  test("what the invitee is answered", () => {
    expect(viewOf(record())).toEqual({
      id: "i1",
      scope: "w1",
      email: "ada@example.com",
      name: "Ada",
      role: "ADMIN",
    });
  });

  test("the hash of a code is sha256 in hex", () => {
    expect(codeHash("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
