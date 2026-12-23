import { describe, expect, test } from "bun:test";
import { recipientOf } from "./recipient.utils";

describe("the recipient of a notice", () => {
  test("is the account under the product's issuer", () => {
    expect(recipientOf("a1")).toEqual({ iss: "storix", sub: "a1" });
  });
});
