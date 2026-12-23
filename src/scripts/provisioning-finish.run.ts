import type { MemberJoinWiring } from "../core/members";
import {
  finishStuckProvisioning,
  type Provisioner,
  type WorkspacesMongo,
} from "../core/workspaces";

// The hourly `provisioning-finish` job's body, apart from its process wiring so
// a spec can run it. Answers the summary line and the exit code: 1 when a
// stuck workspace could not be finished, else 0.
export async function runProvisioningFinish(
  core: WorkspacesMongo,
  provisioner: Provisioner,
  wiring: MemberJoinWiring,
): Promise<{ summary: string; exitCode: 0 | 1 }> {
  const { finished, failed } = await finishStuckProvisioning(
    core,
    provisioner,
    wiring,
  );
  for (const f of failed) {
    console.error(`workspace ${f.workspaceId}: left provisioning:`, f.error);
  }
  return {
    summary: `finished ${finished.length} stuck workspaces, ${failed.length} failed`,
    exitCode: failed.length > 0 ? 1 : 0,
  };
}
