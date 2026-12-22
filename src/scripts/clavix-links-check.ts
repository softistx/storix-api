import { environmentClavixMachine } from "../config/clavix";
import { closeDatabases, connection, core } from "../config/db";
import { clavix, env } from "../config/env";
import { clavixLinksMongo } from "../core/identity";
import { checkLinks } from "./clavix-links-check.run";

// Read only: tells whether every account has a link whose subject the identity
// provider knows. Run it at the cut-over, before the UI is served again. Exits
// 1 when an account is left out, or when the provider cannot be asked.
//
//   bun run clavix-links:check
try {
  const machine = environmentClavixMachine();
  if (!clavix || !machine) throw new Error("the CLAVIX_* settings are not set");
  const accounts = await connection.client
    .db(env.MONGO_CORE_DATABASE)
    .collection<{ _id: string }>("users")
    .find({ type: "user" }, { projection: { _id: 1 } })
    .toArray();
  const report = await checkLinks(
    accounts.map((account) => account._id),
    {
      issuer: clavix.issuer,
      links: clavixLinksMongo(core),
      known: async (id) => (await machine.user({ id })) !== null,
    },
  );
  console.log(JSON.stringify(report, null, 2));
  if (report.reachable < report.accounts) process.exitCode = 1;
} finally {
  await closeDatabases();
}
