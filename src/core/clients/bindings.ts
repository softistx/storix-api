import { tryObjectId } from "@softistx/mongo";
import { type BindingDoc, clientsMongo } from "./models/client-bindings.handle";

export const USED_EVERY_MS = 60_000;

// The one binding that lets this client act in this workspace, or null: none,
// disabled, revoked and an unknown workspace are not told apart.
export async function liveBinding(
  core: unknown,
  workspaceId: string,
  clientId: string,
): Promise<BindingDoc | null> {
  return (
    (await clientsMongo(core).db.clientBindings.findFirst({
      workspaceId,
      clientId,
      status: "ACTIVE",
      revokedAt: null,
    })) ?? null
  );
}

// The bindings of a workspace that are not revoked, disabled ones included.
export function currentBindings(
  core: unknown,
  workspaceId: string,
): Promise<BindingDoc[]> {
  return clientsMongo(core).db.clientBindings.findMany({
    filter: { workspaceId, status: { $ne: "REVOKED" } },
  });
}

export async function bindingById(
  core: unknown,
  workspaceId: string,
  bindingId: string,
): Promise<BindingDoc | null> {
  const id = tryObjectId(bindingId);
  if (!id) return null;
  return (
    (await clientsMongo(core).db.clientBindings.findFirst({
      _id: id,
      workspaceId,
    })) ?? null
  );
}

// Stamps the last use at most once a minute. It is never waited for and never
// fails a request. A raw write, so that using a binding does not move its
// `version` under an admin who is editing it.
export function touchBinding(
  core: unknown,
  binding: Pick<BindingDoc, "_id" | "lastUsedAt">,
  now: Date = new Date(),
): Promise<void> {
  const before = new Date(now.getTime() - USED_EVERY_MS);
  if (binding.lastUsedAt && binding.lastUsedAt > before) {
    return Promise.resolve();
  }
  return clientsMongo(core)
    .db.clientBindings.raw.updateOne(
      {
        _id: binding._id,
        $or: [{ lastUsedAt: null }, { lastUsedAt: { $lte: before } }],
      },
      { $set: { lastUsedAt: now } },
    )
    .then(
      () => undefined,
      (error) => {
        console.error("storix-api: could not stamp a client's last use", error);
      },
    );
}
