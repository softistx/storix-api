import { describe, expect, test } from "bun:test";
import { bindingOfOwner, clientOwner, isClientOwner } from "./owner";

describe("the owner of an app space", () => {
  test("is the binding, never an account", () => {
    expect(clientOwner("b1")).toBe("client:b1");
    expect(bindingOfOwner(clientOwner("b1"))).toBe("b1");
    expect(isClientOwner("client:b1")).toBe(true);
    expect(isClientOwner("0123456789abcdef01234567")).toBe(false);
    expect(isClientOwner(null)).toBe(false);
  });
});
