import { describe, expect, test } from "bun:test";
import type { MediaBucket } from "@softistx/alxia-media";
import { store } from "@/config/tenancy";
import type { ExtractionJob } from "@/queues/extraction";
import { field } from "../../../../test/files.area";
import {
  ADD,
  COPY,
  type FileView,
  filesWorld,
} from "../../../../test/files.harness";
import { setup } from "../../../../test/nodes.harness";
import { smallPdf } from "../../../../test/pdf.fixture";
import { SEARCH } from "../../../../test/search.harness";
import { ADD_VERSION, RESTORE } from "../../../../test/versions.harness";
import { filesMongo } from "../models";
import type { ExtractionQueue, PdfText } from "../rules";
import { readPdfText } from "../utils/pdf.utils";
import type { SweepBucket } from "../utils/sweep.utils";
import { queueUnreadTexts } from "./extraction.requeue.service";
import { extractionHandler, markExtractionFailed } from "./extraction.service";
import { sweepWorkspace } from "./sweep.service";

const jobs: ExtractionJob[] = [];
let redisDown = false;
const queue: ExtractionQueue = {
  add: async (job) => {
    if (redisDown) throw new Error("redis down");
    jobs.push(job as ExtractionJob);
    return {};
  },
};
const files = filesWorld({ extraction: queue });

async function area() {
  const { workspace, at, owner } = await setup(files.ctx.w);
  const root = await owner.root();
  const mongo = filesMongo(await store.databaseOf(workspace.id));
  const bucket = files.ctx.bucket as unknown as MediaBucket & SweepBucket;
  const send = async (query: string, variables: Record<string, unknown>) => {
    const result = await files.ctx.w.send(workspace.owner, query, {
      ...at,
      variables,
    });
    expect(result.errors ?? []).toEqual([]);
    return result;
  };
  const upload = (body: string | Uint8Array, type = "text/plain") =>
    files.upload(workspace.owner, workspace.id, body, type);
  const add = async (
    name: string,
    body: string | Uint8Array,
    type = "text/plain",
  ): Promise<FileView> => {
    const up = await upload(body, type);
    const input = { key: up.key, name, parentId: root.id };
    return field<FileView>(await send(ADD, { input }), "addFile");
  };
  const run = async (
    key: string,
    options: { pdfText?: PdfText; attempt?: number } = {},
  ) => {
    const handler = extractionHandler({
      bucket,
      mongoOf: async () => mongo,
      pdfText: options.pdfText ?? readPdfText,
    });
    await handler({
      data: { workspaceId: workspace.id, key },
      attempt: options.attempt ?? 1,
      attempts: 4,
    } as never);
  };
  const row = (key: string) => mongo.db.fileTexts.raw.findOne({ key });
  const blob = (key: string) => mongo.db.blobs.raw.findOne({ key });
  const hits = async (query: string) =>
    field<{ hits: { node: { name: string }; matchedIn: string }[] }>(
      await send(SEARCH, { query }),
      "search",
    ).hits.map((h) => `${h.node.name}:${h.matchedIn}`);
  return {
    workspace,
    root,
    mongo,
    bucket,
    send,
    upload,
    add,
    run,
    row,
    hits,
    blob,
  };
}

describe("the extraction of a file's text", () => {
  test("a recorded text file is queued, read, and found by its content", async () => {
    const a = await area();
    jobs.length = 0;
    const file = await a.add("notes.txt", "Le résumé du trimestre");
    expect(jobs).toEqual([{ workspaceId: a.workspace.id, key: file.key }]);
    await a.run(file.key);
    expect(await a.row(file.key)).toMatchObject({
      status: "extracted",
      text: "Le résumé du trimestre",
      truncated: false,
    });
    expect((await a.blob(file.key))?.["textAt"]).toBeInstanceOf(Date);
    expect(await a.hits("resume trimestre")).toEqual(["notes.txt:CONTENT"]);
    // A second run changes nothing.
    await a.run(file.key);
    expect((await a.row(file.key))?.["status"]).toBe("extracted");
  });

  test("a code file is read, a binary one posing as text holds nothing", async () => {
    const a = await area();
    const code = await a.add("a.json", '{"zebra": 1}', "application/json");
    const binary = await a.add("b.txt", Uint8Array.from([0x61, 0, 0x62]));
    for (const file of [code, binary]) await a.run(file.key);
    expect((await a.row(code.key))?.["status"]).toBe("extracted");
    expect(await a.row(binary.key)).toMatchObject({ status: "none", text: "" });
  });

  test("Redis down leaves the upload alone, and the backfill queues it later", async () => {
    const a = await area();
    redisDown = true;
    const file = await a.add("late.txt", "plus tard");
    redisDown = false;
    jobs.length = 0;
    expect(await queueUnreadTexts(a.mongo, queue, a.workspace.id, 10)).toBe(1);
    expect(jobs).toEqual([{ workspaceId: a.workspace.id, key: file.key }]);
    await a.run(file.key);
    jobs.length = 0;
    expect(await queueUnreadTexts(a.mongo, queue, a.workspace.id, 10)).toBe(0);
  });

  test("the backfill is paced, and skips what is never read", async () => {
    const a = await area();
    await a.add("one.txt", "one");
    await a.add("two.txt", "two");
    await a.add("x.rtf", "{\\rtf1}", "text/rtf");
    jobs.length = 0;
    expect(await queueUnreadTexts(a.mongo, queue, a.workspace.id, 1)).toBe(1);
    const sweep = await sweepWorkspace(a.mongo, a.bucket, a.workspace.id, {
      extraction: queue,
      log: () => {},
    });
    expect(sweep.texts).toBe(2);
  });

  test("a real PDF is found by its text, a scan holds none", async () => {
    const a = await area();
    const real = await a.add(
      "lettre.pdf",
      smallPdf("Facture acquittee"),
      "application/pdf",
    );
    const scan = await a.add("vide.pdf", smallPdf(""), "application/pdf");
    for (const file of [real, scan]) await a.run(file.key);
    expect(await a.hits("acquittee")).toEqual(["lettre.pdf:CONTENT"]);
    expect(await a.row(scan.key)).toMatchObject({ status: "none", text: "" });
  });

  test("a PDF is read through the port, capped", async () => {
    const a = await area();
    const file = await a.add("d.pdf", "%PDF-1.7 x", "application/pdf");
    const seen: number[] = [];
    await a.run(file.key, {
      pdfText: async (bytes, { maxBytes }) => {
        seen.push(bytes.length, maxBytes);
        return { text: "facture", truncated: true };
      },
    });
    expect(seen).toEqual([10, 200_000]);
    expect(await a.row(file.key)).toMatchObject({
      text: "facture",
      truncated: true,
    });
  });

  test("a damaged PDF fails at once, without a retry", async () => {
    const a = await area();
    const file = await a.add("casse.pdf", "%PDF-1.7 x", "application/pdf");
    await expect(a.run(file.key)).rejects.toMatchObject({ retry: false });
    expect((await a.row(file.key))?.["status"]).toBe("failed");
  });

  test("a failure is recorded after the last attempt only, and the name still finds the file", async () => {
    const a = await area();
    const file = await a.add("contrat.pdf", "%PDF-1.7 x", "application/pdf");
    const pdfText: PdfText = async () => {
      throw new Error("broken");
    };
    await expect(a.run(file.key, { pdfText })).rejects.toThrow("broken");
    expect(await a.row(file.key)).toBeNull();
    await expect(a.run(file.key, { pdfText, attempt: 4 })).rejects.toThrow();
    expect((await a.row(file.key))?.["status"]).toBe("failed");
    expect(await a.hits("contrat")).toEqual(["contrat.pdf:NAME"]);
    const node = await a.mongo.db.nodes.raw.findOne({ blobKey: file.key });
    expect(node?.["status"] as string).toBe(file.status);
  });

  test("a missing object fails at once, and a job that never ran records it", async () => {
    const a = await area();
    const file = await a.add("gone.txt", "gone");
    const other = await a.add("lost.txt", "lost");
    const handler = extractionHandler({
      bucket: { open: async () => null } as never,
      mongoOf: async () => a.mongo,
      pdfText: readPdfText,
    });
    await expect(
      handler({
        data: { workspaceId: a.workspace.id, key: file.key },
        attempt: 1,
        attempts: 4,
      } as never),
    ).rejects.toThrow("is gone");
    expect((await a.row(file.key))?.["status"]).toBe("failed");
    await markExtractionFailed(
      { mongoOf: async () => a.mongo },
      `${a.workspace.id}:${other.key}`,
    );
    expect((await a.row(other.key))?.["status"]).toBe("failed");
  });

  test("a copy shares the text, a new version has its own, a restore finds the old one", async () => {
    const a = await area();
    const file = await a.add("v.txt", "ancienne version");
    await a.run(file.key);
    const made = await a.send(
      "mutation($name: String!, $parentId: ID!) { createFolder(name: $name, parentId: $parentId) { id } }",
      {
        name: "box",
        parentId: a.root.id,
      },
    );
    await a.send(COPY, {
      ids: [file.id],
      parentId: made.data?.["createFolder"].id,
    });
    expect((await a.hits("ancienne")).length).toBe(2);
    jobs.length = 0;
    const up = await a.upload("nouveau texte");
    await a.send(ADD_VERSION, { fileId: file.id, key: up.key });
    expect(jobs).toEqual([{ workspaceId: a.workspace.id, key: up.key }]);
    await a.run(up.key);
    expect(await a.hits("nouveau")).toEqual(["v.txt:CONTENT"]);
    expect((await a.hits("ancienne")).length).toBe(1);
    const first = await a.mongo.db.versions.raw.findOne({ blobKey: file.key });
    await a.send(RESTORE, { fileId: file.id, versionId: String(first?._id) });
    expect((await a.hits("ancienne")).length).toBe(2);
    expect(await a.hits("nouveau")).toEqual([]);
  });

  test("the sweep removes the text with its blob", async () => {
    const a = await area();
    const file = await a.add("s.txt", "éphémère");
    await a.run(file.key);
    await a.mongo.db.nodes.raw.deleteMany({ blobKey: file.key });
    await a.mongo.db.versions.raw.deleteMany({ blobKey: file.key });
    await a.mongo.db.blobs.raw.updateOne(
      { key: file.key },
      { $set: { refs: 0, releasedAt: new Date(0) } },
    );
    const report = await sweepWorkspace(a.mongo, a.bucket, a.workspace.id, {
      log: console.log,
    });
    expect(report).toMatchObject({ released: 1, braked: false });
    expect(await a.row(file.key)).toBeNull();
  });
});
