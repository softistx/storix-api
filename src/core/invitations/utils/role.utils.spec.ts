import { describe, expect, test } from "bun:test";
import { workspaceRoles } from "../../members";
import { isRole } from "./role.utils";

describe("isRole", () => {
  test("accepts the workspace roles and nothing else", () => {
    expect(workspaceRoles.every(isRole)).toBeTrue();
    expect(isRole("admin ")).toBeFalse();
    expect(isRole("")).toBeFalse();
  });
});
