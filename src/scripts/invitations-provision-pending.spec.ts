import { describe, expect, test } from "bun:test";
import { provisionPending } from "./invitations-provision-pending.run";

function ports(dryRun: boolean, refused: string[] = []) {
  const asked: string[] = [];
  const pending: Record<string, string[]> = {
    a: ["grace@storix.test", "ada@storix.test"],
    b: ["grace@storix.test"],
    c: [],
  };
  return {
    asked,
    workspaces: async () => Object.keys(pending),
    pending: async (scope: string) => pending[scope] ?? [],
    provision: async (email: string) => {
      asked.push(email);
      if (refused.includes(email)) throw new Error("refused");
    },
    dryRun,
  };
}

describe("provisioning the pending invitees", () => {
  test("asks once per address and answers counts only", async () => {
    const run = ports(false);
    expect(await provisionPending(run)).toEqual({
      workspaces: 3,
      pending: 2,
      provisioned: 2,
      failed: 0,
    });
    expect(run.asked).toEqual(["grace@storix.test", "ada@storix.test"]);
  });

  test("a dry run asks for nothing", async () => {
    const run = ports(true);
    expect(await provisionPending(run)).toMatchObject({
      pending: 2,
      provisioned: 0,
    });
    expect(run.asked).toEqual([]);
  });

  test("a refused address does not stop the others", async () => {
    const run = ports(false, ["grace@storix.test"]);
    expect(await provisionPending(run)).toMatchObject({
      provisioned: 1,
      failed: 1,
    });
  });
});
