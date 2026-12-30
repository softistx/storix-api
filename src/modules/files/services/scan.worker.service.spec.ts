import { describe, expect, test } from "bun:test";
import type { MediaBucket } from "@softistx/alxia-media";
import { store } from "@/config/tenancy";
import type { ExtractionJob } from "@/queues/extraction";
import { field } from "../../../../test/files.area";
import { ADD, type FileView, filesWorld } from "../../../../test/files.harness";
import { setup } from "../../../../test/nodes.harness";
import { blobOf, SIGNATURE, scanFakes } from "../../../../test/scan.harness";
import { filesMongo } from "../models";
import { type ScanWorkDeps, scanHandler } from "./scan.worker.service";

const scan = scanFakes();
const files = filesWorld({ scanner: scan.scanner, scans: scan.queue });

// A file uploaded while the scanner was down, and the worker that rescans it.
async function held(name = "held.txt") {
  const { workspace, at, owner } = await setup(files.ctx.w);
  const root = await owner.root();
  scan.answer("down");
  const body = `held ${name}`;
  const up = await files.upload(workspace.owner, workspace.id, body);
  const added = await files.ctx.w.send(workspace.owner, ADD, {
    ...at,
    variables: { input: { key: up.key, name, parentId: root.id } },
  });
  const file = field<FileView>(added, "addFile");
  const audited: unknown[] = [];
  const told: unknown[] = [];
  const extracted: ExtractionJob[] = [];
  const deps: ScanWorkDeps = {
    scanner: scan.scanner,
    bucket: files.ctx.bucket as unknown as MediaBucket,
    mongoOf: async (id) => filesMongo(await store.databaseOf(id)),
    workspaceName: async () => "Acme",
    auditor: { record: async (event) => void audited.push(event) },
    notify: { infected: async (notice) => void told.push(notice) },
    renditions: { add: async () => ({}) },
    extraction: {
      add: async (job) => {
        extracted.push(job as ExtractionJob);
        return {};
      },
    },
  };
  const run = () =>
    scanHandler(deps)({
      data: { workspaceId: workspace.id, key: up.key },
      signal: new AbortController().signal,
    } as never);
  const state = async () => (await blobOf(workspace.id, up.key))?.scan;
  const key = up.key;
  return { deps, workspace, file, key, run, state, audited, told, extracted };
}

describe("the scan worker", () => {
  test("a clean verdict releases the file and queues what waited", async () => {
    const a = await held();
    expect(await a.state()).toBe("PENDING");
    expect(scan.jobs.some((job) => job.key === a.key)).toBe(true);
    scan.answer("clean");
    await a.run();
    expect(await a.state()).toBe("CLEAN");
    expect(a.extracted.map((job) => job.key)).toEqual([a.key]);
    expect([a.audited, a.told]).toEqual([[], []]);
  });

  test("an unscannable verdict is stored as such", async () => {
    const a = await held();
    scan.answer("unscannable");
    await a.run();
    expect(await a.state()).toBe("UNSCANNABLE");
  });

  test("an infected verdict audits once and tells the owner once", async () => {
    const a = await held("bad.txt");
    scan.answer("infected");
    await a.run();
    await a.run();
    expect(await a.state()).toBe("INFECTED");
    expect(a.extracted).toEqual([]);
    expect(a.audited).toHaveLength(1);
    expect(a.audited[0]).toMatchObject({
      action: "file.infected",
      actor: { type: "SYSTEM" },
      target: { id: a.file.id, name: "bad.txt" },
      meta: { signature: SIGNATURE },
    });
    expect(a.told).toHaveLength(1);
    expect(a.told[0]).toMatchObject({
      workspace: "Acme",
      ownerId: (await blobOf(a.workspace.id, a.key))?.uploadedBy,
      node: { id: a.file.id, name: "bad.txt" },
    });
  });

  test("no verdict fails the job and leaves the file pending", async () => {
    const a = await held();
    await expect(a.run()).rejects.toThrow();
    expect(await a.state()).toBe("PENDING");
    scan.answer("clean");
    await a.run();
    expect(await a.state()).toBe("CLEAN");
  });

  test("a gone original fails for good, never clean", async () => {
    const a = await held();
    scan.answer("clean");
    a.deps.bucket = { open: async () => null } as unknown as MediaBucket;
    await expect(a.run()).rejects.toMatchObject({ retry: false });
    expect(await a.state()).toBe("PENDING");
  });
});
