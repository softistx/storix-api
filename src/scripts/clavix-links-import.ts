import { identity } from "../config/auth";
import { closeDatabases, core } from "../config/db";
import { clavix } from "../config/env";
import { clavixLinksMongo } from "../core/identity";
import { importLinks, parseMapping } from "./clavix-links-import.run";

// Links the accounts imported into the identity provider to their subjects,
// from the import's mapping. Needed for each row whose subject differs from
// the account id; safe to run again. Exits 1 when a row was left unlinked.
//
//   bun run clavix-links:import --file mapping.jsonl [--dry-run]
const args = Bun.argv.slice(2);
const file = args[args.indexOf("--file") + 1];
try {
  if (!clavix) throw new Error("the CLAVIX_* settings are not set");
  if (!args.includes("--file") || !file) {
    throw new Error(
      "usage: clavix-links:import --file mapping.jsonl [--dry-run]",
    );
  }
  const dryRun = args.includes("--dry-run");
  const report = await importLinks(parseMapping(await Bun.file(file).text()), {
    issuer: clavix.issuer,
    links: clavixLinksMongo(core),
    existing: async (ids) =>
      new Set((await identity.accounts.byIds(ids)).map((a) => a.accountId)),
    dryRun,
  });
  console.log(JSON.stringify({ dryRun, ...report }, null, 2));
  const left =
    report.unknownAccount.length +
    report.unverified.length +
    report.conflicts.length;
  if (left > 0) process.exitCode = 1;
} finally {
  await closeDatabases();
}
