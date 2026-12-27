import { type MediaBucket, mediaPlace } from "@softistx/alxia-media";
import { fail } from "@/i18n/fail";
import { logoNotFound } from "../workspaces.errors";

// Where a workspace's logos lie: `workspaces/<id>/logos/<key>`.
export const logoPrefix = (workspaceId: string) =>
  `workspaces/${workspaceId}/logos/`;

const placeOf = (workspaceId: string) =>
  mediaPlace("logos", `workspaces/${workspaceId}`);

// Refuses a key no logo of this workspace was uploaded under: another
// workspace's object lies under another prefix, so it is as absent as one
// never sent. `key` is a media key (`checkedChanges`).
export async function assertLogoStored(
  bucket: MediaBucket | undefined,
  workspaceId: string,
  key: string,
): Promise<void> {
  if (!bucket) throw fail("storage.errors.unavailable", { status: 503 });
  let opened: Awaited<ReturnType<MediaBucket["open"]>>;
  try {
    opened = await bucket.open({ key: placeOf(workspaceId)(key) });
  } catch {
    throw fail("storage.errors.unavailable", { status: 503 });
  }
  if (!opened) throw logoNotFound();
  await opened.stream.cancel().catch(() => undefined);
}

// Deletes a logo the workspace no longer shows, best effort: one that stays is
// removed by the storage sweep. Never throws.
export async function dropLogo(
  bucket: MediaBucket | undefined,
  workspaceId: string,
  key: string,
): Promise<void> {
  if (!bucket) return;
  try {
    await bucket.delete({ key: placeOf(workspaceId)(key) });
  } catch (error) {
    console.error(
      `storix-api: could not delete the previous logo ${key} of workspace ${workspaceId}: ${error instanceof Error ? error.message : error}`,
    );
  }
}
