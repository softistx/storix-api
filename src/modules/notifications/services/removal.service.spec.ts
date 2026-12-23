import { describe, expect, test } from "bun:test";
import { tenancy } from "@/config/tenancy";
import { noticeFixture, storedNotices } from "../../../../test/notices.harness";
import { notificationsMongo } from "../models";
import { recipientOf } from "../utils";
import { dropWorkspaceNotices } from "./removal.service";

describe("dropWorkspaceNotices", () => {
  test("drops that account's notices of that workspace and no other", async () => {
    const f = noticeFixture();
    const gone = crypto.randomUUID();
    const other = crypto.randomUUID();
    const notice = (workspaceId: string) => ({
      type: "quota" as const,
      ref: workspaceId,
      data: { workspaceId, percent: 85 },
    });
    await f.centre.notify(recipientOf(gone), notice("left"));
    await f.centre.notify(recipientOf(gone), notice("kept"));
    await f.centre.notify(recipientOf(other), notice("left"));

    await dropWorkspaceNotices(notificationsMongo(tenancy.core), gone, "left");

    const mine = await storedNotices(gone);
    expect(mine.map((row) => row.data["workspaceId"])).toEqual(["kept"]);
    expect(await storedNotices(other)).toHaveLength(1);
  });
});
