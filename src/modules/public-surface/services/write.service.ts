import type { MediaBucket } from "@softistx/alxia-media";
import type { AuditActor, Auditor } from "@/core/audit";
import { clientOwner } from "@/core/clients/owner";
import type { Notify } from "@/core/notify";
import { activeWorkspaceName, workspacesMongo } from "@/core/workspaces";
import {
  addFile,
  type ExtractionQueue,
  filesMongo,
  type RenditionsQueue,
  recordFileAdd,
} from "@/modules/files/public";
import {
  createFolder,
  nameOf,
  nodeView,
  recordFolderCreate,
} from "@/modules/nodes/public";
import type { Grant } from "./grant.service";
import { claimUpload, ownKey } from "./ledger.service";

export interface WriteDeps {
  core: unknown;
  bucket: MediaBucket | undefined;
  renditions: RenditionsQueue | undefined;
  extraction: ExtractionQueue | undefined;
  auditor: Auditor;
  notify: Notify;
  ip: string | undefined;
}

// Who the log says did it: the client app, under the token's subject.
const done = (deps: WriteDeps, grant: Grant) => {
  const actor: AuditActor = {
    type: "CLIENT",
    id: grant.bindingId,
    label: grant.subject,
  };
  return {
    workspaceId: grant.workspaceId,
    actor,
    ip: deps.ip,
    auditor: deps.auditor,
  };
};

// Adds a file this token uploaded to the folder the grant was checked on, owned
// by the app's space.
export async function addUploaded(
  deps: WriteDeps,
  grant: Grant,
  input: { key: string; name: string },
) {
  await ownKey(grant, input.key);
  const core = workspacesMongo(deps.core);
  const added = await addFile(
    filesMongo(grant.database as never),
    core,
    deps.bucket,
    deps.renditions,
    deps.extraction,
    {
      workspaceId: grant.workspaceId,
      accountId: clientOwner(grant.bindingId),
      key: input.key,
      name: input.name,
      parentId: grant.node.id,
      onConflict: "KEEP_BOTH",
      claim: (tx, object) =>
        claimUpload(tx, grant, { key: input.key, ...object }),
    },
  );
  await recordFileAdd(done(deps, grant), added.node);
  await usageChanged(deps, grant.workspaceId);
  return nodeView(added.node);
}

export async function makeFolder(deps: WriteDeps, grant: Grant, name: string) {
  const node = await createFolder(grant.nodes, {
    parentId: grant.node.id,
    name: nameOf(name),
    accountId: clientOwner(grant.bindingId),
  });
  await recordFolderCreate(done(deps, grant), node);
  return nodeView(node);
}

// The file is added whatever the notification does.
async function usageChanged(deps: WriteDeps, workspaceId: string) {
  try {
    const name = await activeWorkspaceName(
      workspacesMongo(deps.core),
      workspaceId,
    );
    if (name === null) return;
    await deps.notify.usage({
      scope: { core: deps.core, tenant: { id: workspaceId, name } },
    } as never);
  } catch (error) {
    console.error(
      `storix-api: the usage notice could not be sent: ${error instanceof Error ? error.message : error}`,
    );
  }
}
