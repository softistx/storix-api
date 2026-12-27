import { ObjectId } from "mongodb";
import { tenancy } from "@/config/tenancy";
import { workspacesMongo } from "@/core/workspaces";

// Suspends or restores a workspace in the store, as the console does.
export async function setSuspended(workspaceId: string, suspended: boolean) {
  const { db } = workspacesMongo(tenancy.core);
  await db.workspaces.raw.updateOne(
    { _id: new ObjectId(workspaceId) },
    { $set: { suspendedAt: suspended ? new Date() : null } },
  );
}
