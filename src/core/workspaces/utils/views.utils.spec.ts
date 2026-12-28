import { describe, expect, test } from "bun:test";
import type { Workspace } from "../services";
import { view } from "./views.utils";

describe("workspace view", () => {
  test("says the workspace with the caller's role, and nothing else", () => {
    const createdAt = new Date();
    const workspace = {
      id: "w",
      slug: "acme",
      name: "Acme",
      status: "active",
      logoKey: null,
      iconName: "classic/solid/briefcase",
      createdAt,
      suspendedAt: null,
    } as unknown as Workspace;
    expect(view(workspace, "ADMIN")).toEqual({
      id: "w",
      slug: "acme",
      name: "Acme",
      logoKey: null,
      iconName: "classic/solid/briefcase",
      myRole: "ADMIN",
      createdAt,
      suspendedAt: null,
    });
  });
});
