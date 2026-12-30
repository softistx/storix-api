import { describe, expect, test } from "bun:test";
import { store } from "@/config/tenancy";
import type { ScanJob } from "@/queues/scan";
import { filesWorld } from "../../../../test/files.harness";
import { setup } from "../../../../test/nodes.harness";
import { filesMongo } from "../models";
import { queuePendingScans } from "./scan.requeue.service";

const files = filesWorld();

describe("queuePendingScans", () => {
  test("queues the held pending blobs only, a batch at a time", async () => {
    const { workspace } = await setup(files.ctx.w);
    const mongo = filesMongo(await store.databaseOf(workspace.id));
    const blob = (key: string, refs: number, scan?: "PENDING" | "CLEAN") => ({
      key,
      refs,
      size: 1,
      mimeType: "text/plain",
      createdAt: new Date(),
      ...(scan && { scan }),
    });
    await mongo.db.blobs.raw.insertMany([
      blob("first", 1, "PENDING"),
      blob("second", 2, "PENDING"),
      blob("freed", 0, "PENDING"),
      blob("clean", 1, "CLEAN"),
      blob("old", 1),
    ] as never);
    const jobs: { job: ScanJob; id: string | undefined }[] = [];
    const queue = {
      add: async (job: ScanJob, options?: { id?: string }) => {
        jobs.push({ job, id: options?.id });
        return {};
      },
    };
    expect(await queuePendingScans(mongo, queue, workspace.id)).toBe(2);
    expect(jobs.map((j) => j.id)).toEqual([
      `${workspace.id}:first`,
      `${workspace.id}:second`,
    ]);
    expect(await queuePendingScans(mongo, queue, workspace.id, 1)).toBe(1);
  });
});
