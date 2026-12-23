import { describe, expect, test } from "bun:test";
import type { MemberDoc } from "../services";
import { memberView } from "./views.utils";

const joined = new Date();
const member = {
  id: "m",
  accountId: "a",
  role: "MEMBER",
  createdAt: joined,
} as unknown as MemberDoc;

describe("memberView", () => {
  test("names the member from their account", () => {
    const account = { accountId: "a", name: "Ada", email: "ada@example.com" };
    expect(memberView(member, account as never)).toEqual({
      id: "m",
      accountId: "a",
      name: "Ada",
      email: "ada@example.com",
      role: "MEMBER",
      joinedAt: joined,
    });
  });

  test("leaves name and email null without an account", () => {
    expect(memberView(member, undefined)).toMatchObject({
      name: null,
      email: null,
    });
  });
});
