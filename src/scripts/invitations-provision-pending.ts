import { identity } from "../config/auth";
import { closeDatabases, core } from "../config/db";
import { clavix } from "../config/env";
import { workspacesMongo } from "../core/workspaces";
import { provisionPending } from "./invitations-provision-pending.run";

// Run once at the cut-over to the identity provider: creates there the users
// of the pending invitations, with no mail. Safe to run again (the provider
// limits how fast; run it again for what failed). Prints counts only, and
// exits 1 when an invitee was left out.
//
//   bun run invitations:provision-pending [--dry-run]
const dryRun = Bun.argv.includes("--dry-run");
try {
  if (!clavix) throw new Error("the CLAVIX_* settings are not set");
  const report = await provisionPending({
    workspaces: async () =>
      (await workspacesMongo(core).db.workspaces.findMany({})).map((w) => w.id),
    pending: identity.invitations.pendingAddresses,
    provision: identity.invitations.provisionInvitee,
    dryRun,
  });
  console.log(JSON.stringify({ dryRun, ...report }, null, 2));
  if (report.failed > 0) process.exitCode = 1;
} finally {
  await closeDatabases();
}
