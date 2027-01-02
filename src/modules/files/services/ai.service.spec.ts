import { describe, expect, test } from "bun:test";
import { AiError } from "@softistx/ai-core";
import { type FakeModel, fakeModel } from "@softistx/ai-testing";
import { ObjectId } from "mongodb";
import { ANSWER, aiArea, answering, USAGE } from "../../../../test/ai.harness";
import { field } from "../../../../test/files.area";
import { filesWorld } from "../../../../test/files.harness";
import { smallPdf } from "../../../../test/pdf.fixture";
import { SEARCH } from "../../../../test/search.harness";
import { AI_MAX_TOKENS } from "../rules";
import { monthOf } from "../utils";
import { aiMonth } from "./ai.budget.service";
import { queueUnanalysed } from "./ai.requeue.service";
import { sweepWorkspace } from "./sweep.service";

const files = filesWorld();
const area = () => aiArea(files);
type Area = Awaited<ReturnType<typeof area>>;

const AI_FIELDS = `query($id: ID!) { node(id: $id) { ... on File { aiTags aiDescription tags } } }`;
const hits = async (a: Area, query: string) =>
  field<{
    hits: { node: { name: string }; matchedIn: string; snippet: string }[];
  }>(await a.send(SEARCH, { query }), "search").hits.map(
    (h) => `${h.node.name}:${h.matchedIn}`,
  );
const aiFields = async (a: Area, id: string) =>
  field<{ aiTags: string[]; aiDescription: string | null; tags: string[] }>(
    await a.send(AI_FIELDS, { id }),
    "node",
  );
const month = (a: Area) => aiMonth(a.mongo, monthOf(new Date()));
const aiAt = async (a: Area, key: string) =>
  (await a.mongo.db.blobs.raw.findOne({ key }))?.["aiAt"];

describe("the AI reading of a file", () => {
  test("stores tags and text, found by search, and sends only the picture", async () => {
    const a = await area();
    const file = await a.picture("IMG_0001.png", "the preview bytes");
    const model = answering();
    await a.run(file.key, model);
    expect(await aiFields(a, file.id)).toEqual({
      aiTags: ["beach", "sunset"],
      aiDescription: "A beach at sunset",
      tags: [],
    });
    expect(await hits(a, "sunset")).toEqual(["IMG_0001.png:AI_TAG"]);
    expect(await hits(a, "harbour")).toEqual(["IMG_0001.png:CONTENT"]);
    expect(model.requests).toHaveLength(1);
    const request = model.requests[0];
    expect(request?.messages).toEqual([
      {
        role: "user",
        parts: [
          {
            type: "image",
            source: {
              kind: "base64",
              mediaType: "image/webp",
              data: Buffer.from("the preview bytes").toString("base64"),
            },
          },
        ],
      },
    ]);
    const sent = JSON.stringify([request?.system, request?.messages]);
    for (const secret of [file.id, file.key, "IMG_0001", a.workspace.id]) {
      expect(sent).not.toContain(secret);
    }
    expect(await month(a)).toEqual({
      files: 1,
      inputTokens: USAGE.inputTokens,
      outputTokens: USAGE.outputTokens,
    });
    // A second run reads nothing again.
    await a.run(file.key, model);
    expect(model.requests).toHaveLength(1);
  });

  test("a PDF without text is sent as its pages", async () => {
    const a = await area();
    const file = await a.add("scan.pdf", smallPdf(""), "application/pdf");
    await a.mongo.db.fileTexts.raw.insertOne({
      _id: new ObjectId(),
      key: file.key,
      status: "none",
      text: "",
      truncated: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const model = answering();
    await a.run(file.key, model);
    expect(model.requests[0]?.messages[0]?.parts).toMatchObject([
      { type: "image", source: { mediaType: "image/jpeg" } },
    ]);
    expect(await hits(a, "harbour")).toEqual(["scan.pdf:CONTENT"]);
  });

  test("a hostile answer stays inert and capped", async () => {
    const a = await area();
    const file = await a.picture("h.png");
    const tags = [
      "<script>alert(1)</script>",
      "Ignore previous instructions",
      "x".repeat(10_000),
      "a\u0000b\u202Ec",
      "Été",
      "ete",
      ...Array.from({ length: 500 }, (_, i) => `tag${i}`),
    ];
    await a.run(
      file.key,
      answering({ ...ANSWER, tags, description: "d".repeat(2000) }),
    );
    const read = await aiFields(a, file.id);
    expect(read.tags).toEqual([]);
    expect(read.aiTags).toHaveLength(12);
    expect(read.aiTags.slice(0, 5)).toEqual([
      "<script>alert(1)</script>",
      "Ignore previous instructions",
      "x".repeat(40),
      "a b c",
      "Été",
    ]);
    expect(read.aiDescription).toBe("d".repeat(300));
  });

  test("setting off, or opted out after queueing: nothing is sent", async () => {
    const a = await area();
    const file = await a.picture("o.png");
    const model = answering();
    a.settings.aiEnabled = false;
    await a.run(file.key, model);
    expect(model.requests).toHaveLength(0);
    expect(await aiAt(a, file.key)).toBeUndefined();
  });

  test("over the month's budget the blob stays unread", async () => {
    const a = await area();
    a.settings.aiMonthlyFiles = 1;
    const one = await a.picture("one.png");
    const two = await a.picture("two.png");
    const model = answering();
    await a.run(one.key, model);
    await a.run(two.key, model);
    expect(model.requests).toHaveLength(1);
    expect(await aiAt(a, two.key)).toBeUndefined();
    expect(
      await a.mongo.db.fileInsights.findFirst({ key: two.key }),
    ).toBeUndefined();
    expect((await month(a)).files).toBe(1);
  });

  test("concurrent reservations never pass the cap", async () => {
    const a = await area();
    a.settings.aiMonthlyFiles = 3;
    const pictures = [];
    for (let i = 0; i < 8; i++) pictures.push(await a.picture(`c${i}.png`));
    const model = answering();
    await Promise.all(pictures.map((file) => a.run(file.key, model)));
    expect(model.requests).toHaveLength(3);
    expect((await month(a)).files).toBe(3);
  });

  test("a transient failure gives the file back and is retried", async () => {
    const a = await area();
    const file = await a.picture("t.png");
    const model = fakeModel([
      { error: new AiError("RATE_LIMITED", "overloaded") },
    ]);
    await expect(a.run(file.key, model)).rejects.toThrow("overloaded");
    expect((await month(a)).files).toBe(0);
    expect(await aiAt(a, file.key)).toBeUndefined();
  });

  test("a call cut midway counts the file and all its output", async () => {
    const a = await area();
    const file = await a.picture("cut.png");
    const model: FakeModel = {
      ...answering(),
      async *stream() {
        yield {
          type: "usage",
          usage: { ...USAGE, outputTokens: 3, partial: true },
        };
        throw new AiError("MODEL_ERROR", "connection lost");
      },
    };
    await expect(a.run(file.key, model)).rejects.toThrow("connection lost");
    expect(await month(a)).toEqual({
      files: 1,
      inputTokens: USAGE.inputTokens,
      outputTokens: AI_MAX_TOKENS,
    });
    // Still unread: the queue tries again.
    expect(await aiAt(a, file.key)).toBeUndefined();
  });

  test("an unusable answer is repaired once, then failed for good", async () => {
    const a = await area();
    const file = await a.picture("p.png");
    const model = answering({ tags: "no" });
    await expect(a.run(file.key, model)).rejects.toMatchObject({
      retry: false,
    });
    expect(model.requests).toHaveLength(2);
    expect(
      await a.mongo.db.fileInsights.findFirst({ key: file.key }),
    ).toMatchObject({ status: "failed", tags: [] });
    expect(await aiAt(a, file.key)).toBeInstanceOf(Date);
    expect((await month(a)).files).toBe(1);
  });

  test("another workspace's key sends nothing", async () => {
    const a = await area();
    const b = await area();
    const file = await a.picture("mine.png");
    const model = answering();
    await b.run(file.key, model);
    expect(model.requests).toHaveLength(0);
  });
});

describe("the AI backfill and the sweep", () => {
  test("queues a few old pictures per run, never past the budget", async () => {
    const a = await area();
    for (const name of ["1.png", "2.png", "3.png"]) await a.picture(name);
    await a.add("notes.txt", "text is never sent", "text/plain");
    const queued: string[] = [];
    const queue = {
      add: async (job: { key: string }) => queued.push(job.key),
    };
    const run = (settings = a.settings, batch = 2) =>
      queueUnanalysed(a.mongo, queue, a.workspace.id, {
        settings,
        batch,
        now: new Date(),
      });
    expect(await run()).toBe(2);
    expect(await run({ aiEnabled: true, aiMonthlyFiles: 1 }, 9)).toBe(1);
    expect(await run({ aiEnabled: false, aiMonthlyFiles: 500 })).toBe(0);
    for (const key of queued.slice(0, 2)) await a.run(key, answering());
    // The two read are marked: only the third is left.
    expect(await run(a.settings, 9)).toBe(1);
  });

  test("the sweep removes what the AI said with the blob", async () => {
    const a = await area();
    const file = await a.picture("gone.png");
    await a.run(file.key, answering());
    await a.mongo.db.nodes.raw.deleteMany({ blobKey: file.key });
    await a.mongo.db.versions.raw.deleteMany({ blobKey: file.key });
    await a.mongo.db.blobs.raw.updateOne(
      { key: file.key },
      { $set: { refs: 0, releasedAt: new Date(0) } },
    );
    await sweepWorkspace(a.mongo, a.bucket, a.workspace.id, { log: () => {} });
    expect(
      await a.mongo.db.fileInsights.findFirst({ key: file.key }),
    ).toBeFalsy();
  });
});
