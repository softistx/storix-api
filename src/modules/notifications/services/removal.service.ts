import type { NotificationsMongo } from "../models";
import { recipientOf } from "../utils";

// An account that left a workspace keeps none of that workspace's notices.
export async function dropWorkspaceNotices(
  mongo: NotificationsMongo,
  accountId: string,
  workspaceId: string,
): Promise<void> {
  await mongo.db.notifyNotices.raw.deleteMany({
    ...recipientOf(accountId),
    "data.workspaceId": workspaceId,
  });
}
