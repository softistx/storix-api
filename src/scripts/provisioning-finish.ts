import { closeDatabases, core } from "../config/db";
import { store } from "../config/tenancy";
import { members } from "../config/wiring";
import { workspacesMongo } from "../core/workspaces";
import { runProvisioningFinish } from "./provisioning-finish.run";

// The hourly `provisioning-finish` job: opens the workspaces a crash left in
// `provisioning` for more than an hour (they keep their slug until then). It
// removes nothing; it exits 1 when one could not be finished.
//
//   bun run provisioning:finish
try {
  const { summary, exitCode } = await runProvisioningFinish(
    workspacesMongo(core),
    store,
    members,
  );
  console.log(summary);
  process.exitCode = exitCode;
} finally {
  await closeDatabases();
}
