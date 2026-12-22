import { z } from "zod";
import type { ClavixLinks } from "../core/identity";

// One line of the provider's user import output (`mapping.jsonl`).
const Row = z.object({
  externalId: z.string().min(1),
  sub: z.string().min(1),
  status: z.enum(["CREATED", "EXISTING"]),
  emailVerified: z.boolean(),
});

export type MappingRow = z.infer<typeof Row>;

export function parseMapping(text: string): MappingRow[] {
  return text.split("\n").flatMap((line, index) => {
    if (line.trim() === "") return [];
    try {
      return [Row.parse(JSON.parse(line))];
    } catch {
      throw new Error(`line ${index + 1} is not a mapping row`);
    }
  });
}

export type ImportPorts = {
  issuer: string;
  links: ClavixLinks;
  // The ids among `ids` that are accounts.
  existing: (ids: string[]) => Promise<ReadonlySet<string>>;
  dryRun: boolean;
};

// Links each imported subject to the account its row was exported from. Inserts
// only. A subject linked to another account is a conflict and stays as it is,
// and so is an account another subject took by its address: an operator
// decides who that account belongs to.
// An EXISTING user with an unverified address is left out: whoever signed up
// with that address at the provider must not get the account.
export async function importLinks(
  rows: MappingRow[],
  { issuer, links, existing, dryRun }: ImportPorts,
) {
  const accounts = await existing(rows.map((row) => row.externalId));
  const takenByAddress = async (accountId: string, sub: string) => {
    const subject = await links.addressSubjectOf(issuer, accountId);
    return subject !== null && subject !== sub;
  };
  const report = {
    linked: 0,
    unchanged: 0,
    unknownAccount: [] as string[],
    unverified: [] as string[],
    conflicts: [] as string[],
  };

  for (const { externalId, sub, status, emailVerified } of rows) {
    const key = { issuer, subject: sub };
    if (!accounts.has(externalId)) report.unknownAccount.push(externalId);
    else if (status === "EXISTING" && !emailVerified) {
      report.unverified.push(externalId);
    } else if (await takenByAddress(externalId, sub)) {
      report.conflicts.push(externalId);
    } else {
      const held = await links.find(key);
      const winner =
        held ?? (dryRun ? externalId : await links.add(key, externalId));
      // Read again: a first sign-in may have run while the row was added.
      const lost =
        winner !== externalId || (await takenByAddress(externalId, sub));
      if (lost) report.conflicts.push(externalId);
      else if (held === null) report.linked += 1;
      else report.unchanged += 1;
    }
  }
  return report;
}
