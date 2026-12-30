import { describe, expect, test } from "bun:test";
import { checkLinks } from "./clavix-links-check.run";

const subjects: Record<string, string[]> = {
  same: ["same"],
  imported: ["imported", "sub-imported"],
  stale: ["stale"],
  none: [],
};

const ports = (known: (subject: string) => Promise<boolean>) => ({
  issuer: "https://id.storix.test",
  links: {
    subjectsOf: async (_: string, accountId: string) =>
      subjects[accountId] ?? [],
  },
  known,
});

describe("checking the links of the accounts", () => {
  test("an account needs one link whose subject the provider knows", async () => {
    const provider = new Set(["same", "sub-imported"]);

    const report = await checkLinks(
      Object.keys(subjects),
      ports(async (subject) => provider.has(subject)),
    );

    expect(report).toEqual({
      accounts: 4,
      reachable: 2,
      noLink: ["none"],
      unknownSubject: ["stale"],
    });
  });

  test("a provider that cannot answer fails the check", async () => {
    const down = ports(async () => {
      throw new Error("down");
    });

    await expect(checkLinks(["same"], down)).rejects.toThrow("down");
  });
});
