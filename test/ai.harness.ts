import type { ModelRequest, Usage } from "@softistx/ai-core";
import { type FakeModel, fakeModel } from "@softistx/ai-testing";
import type { MediaBucket } from "@softistx/alxia-media";
import { mediaPlace } from "@softistx/alxia-media";
import { store } from "@/config/tenancy";
import { filesMongo } from "@/modules/files/models";
import type { AiSettings } from "@/modules/files/rules";
import { aiHandler } from "@/modules/files/services/ai.service";
import type { SweepBucket } from "@/modules/files/utils/sweep.utils";
import { field } from "./files.area";
import { ADD, type FileView, type filesWorld, png } from "./files.harness";
import { setup } from "./nodes.harness";

export const USAGE: Usage = {
  inputTokens: 100,
  outputTokens: 20,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

export const ANSWER = {
  tags: ["beach", "sunset"],
  text: "Welcome to the harbour",
  language: "en",
  description: "A beach at sunset",
};

// A model that answers `object` to every call.
export const answering = (object: unknown = ANSWER): FakeModel =>
  fakeModel((_req: ModelRequest) => ({ object, usage: USAGE }));

// A workspace with AI on, pictures with their preview and the job's handler run
// by hand over a fake model.
export async function aiArea(files: ReturnType<typeof filesWorld>) {
  const { workspace, at, owner } = await setup(files.ctx.w);
  const root = await owner.root();
  const mongo = filesMongo(await store.databaseOf(workspace.id));
  const bucket = files.ctx.bucket as unknown as MediaBucket & SweepBucket;
  const settings: AiSettings = { aiEnabled: true, aiMonthlyFiles: 500 };
  const send = async (query: string, variables: Record<string, unknown>) => {
    const result = await files.ctx.w.send(workspace.owner, query, {
      ...at,
      variables,
    });
    if (result.errors) throw new Error(JSON.stringify(result.errors));
    return result;
  };
  const add = async (
    name: string,
    body: string | Uint8Array,
    type: string,
  ): Promise<FileView> => {
    const up = await files.upload(workspace.owner, workspace.id, body, type);
    const input = { key: up.key, name, parentId: root.id };
    return field<FileView>(await send(ADD, { input }), "addFile");
  };
  // A picture, and the preview the renditions worker would have written.
  let size = 100;
  const picture = async (name: string, preview = `preview of ${name}`) => {
    const file = await add(name, png(size++), "image/png");
    const place = mediaPlace("files", `workspaces/${workspace.id}`);
    await files.ctx.bucket.put(
      { key: place(file.key, "preview") },
      Buffer.from(preview),
      { type: "image/webp" },
    );
    return file;
  };
  const run = (key: string, model: FakeModel, attempt = 1) =>
    aiHandler({
      bucket,
      mongoOf: async () => mongo,
      settingsOf: async () => settings,
      model,
      now: () => new Date(),
    })({
      data: { workspaceId: workspace.id, key },
      attempt,
      attempts: 4,
    } as never);
  return {
    workspace,
    at,
    owner,
    root,
    mongo,
    bucket,
    settings,
    send,
    add,
    picture,
    run,
  };
}
