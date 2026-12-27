import { describe, expect, test } from "bun:test";
import { FRESH_FOR_MS, type Principal } from "../identity.port";
import { viewerOf } from "./viewer.utils";

const at = new Date("2030-01-10T12:00:00.000Z");
const principal: Principal = {
  accountId: "a1",
  issuer: "https://id.example",
  subject: "s1",
  email: "ada@example.com",
  name: "Ada",
  locale: "fr",
  emailVerified: true,
  secondFactor: true,
  authenticatedAt: at,
};

describe("viewerOf", () => {
  test("the person as the schema says them", () => {
    expect(viewerOf(principal)).toEqual({
      id: "a1",
      email: "ada@example.com",
      name: "Ada",
      emailVerified: true,
      locale: "FR",
      hasSecondFactor: true,
      sessionConfirmedUntil: new Date(at.getTime() + FRESH_FOR_MS),
    });
  });

  test("English otherwise, and no confirmation without a sign-in time", () => {
    const view = viewerOf({
      ...principal,
      locale: "en",
      authenticatedAt: null,
    });

    expect(view.locale).toBe("EN");
    expect(view.sessionConfirmedUntil).toBeNull();
  });
});
