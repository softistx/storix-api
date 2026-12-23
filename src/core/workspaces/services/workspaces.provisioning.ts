import { type MemberJoinWiring, memberJoined } from "../../members";
import type { Provisioner, WorkspacesMongo } from "./workspaces.service";

// A creation lasts seconds: a workspace still `provisioning` after this long
// was left by a process that stopped before opening it.
export const STUCK_AFTER_MS = 60 * 60 * 1000;

export interface ProvisioningReport {
  finished: string[];
  failed: { workspaceId: string; error: unknown }[];
}

// Finishes the creations a crash left in `provisioning` for longer than
// `STUCK_AFTER_MS`: what `createWorkspace` still had to do, on behalf of the
// owner. Every step runs again safely, and the opening is conditional on the
// row's version. Nothing is ever removed: a workspace that cannot be finished
// is reported and left for the next run.
export async function finishStuckProvisioning(
  mongo: WorkspacesMongo,
  provisioner: Provisioner,
  wiring: MemberJoinWiring,
  now: Date = new Date(),
): Promise<ProvisioningReport> {
  const before = new Date(now.getTime() - STUCK_AFTER_MS);
  const stuck = await mongo.db.workspaces.findMany({
    filter: { status: "provisioning", createdAt: { $lt: before } },
  });
  const report: ProvisioningReport = { finished: [], failed: [] };
  for (const workspace of stuck) {
    try {
      const owner = await mongo.db.members.findFirst({
        workspaceId: workspace._id,
        role: "OWNER",
        removedAt: null,
      });
      if (!owner) throw new Error("it has no owner");
      await provisioner.prepare(workspace.id);
      await provisioner.activate(workspace.id, owner.accountId);
      await memberJoined(wiring, owner);
      report.finished.push(workspace.id);
    } catch (error) {
      report.failed.push({ workspaceId: workspace.id, error });
    }
  }
  return report;
}
