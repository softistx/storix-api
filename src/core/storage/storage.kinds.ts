import {
  defineMediaKind,
  MEDIA_SIGNATURES,
  type MediaUploadIntent,
} from "@softistx/alxia-media";
import { withImageRendition } from "@softistx/alxia-media/image";
import { memberActor } from "@/core/audit";
import { hasRoom, workspacesMongo } from "@/core/workspaces";
import {
  accessOf,
  authorizeAvatarWrite,
  authorizeFileRead,
  authorizeRead,
  authorizeWrite,
} from "./storage.access";
import type { MediaRequires } from "./storage.context";
import type { FileReader } from "./storage.keys";
import type { UploadLimit } from "./storage.limit";
import { authorizeLogoRead, authorizeLogoWrite } from "./storage.logos";
import { type Scanning, scanOption } from "./storage.scan";

const MIB = 1024 * 1024;

export const FILES_MAX_BYTES = 95 * MIB;
// The sizes of a file the worker makes (plan §3.4): `thumb` and `preview`, then
// the four crops centred on the focal point. Kept equal to the worker's
// `RENDITION_SIZES` (src/modules/files/rules/renditions.rules.ts) by a spec.
export const FILES_SIZES = [
  "thumb",
  "preview",
  "square",
  "portrait",
  "story",
  "landscape",
] as const;
export const AVATARS_MAX_BYTES = 10 * MIB;
export const LOGOS_MAX_BYTES = MIB;
// Whether an upload of this declared type has its first bytes checked.
export const sniffable = (type: string): boolean =>
  Object.hasOwn(MEDIA_SIGNATURES, type);

// The kinds (plan §3.4). `files` takes any type: known signatures are sniffed
// and a type outside the inline-safe list is served as an attachment.
// Every use revalidates (`private, no-cache`): a reader can lose access.
// Only `files` is counted against the quota: an avatar or a logo is not
// recorded as a file and weighs at most 10 MiB, a logo 1 MiB. `logos` are
// workspaces' pictures (storage.logos.ts); the storage sweep removes the ones
// no workspace shows (src/scripts/storage-sweep.logos.ts).
// `files` names its sizes (`thumb`, `preview` and the four crops) and the worker writes them
// (src/modules/files/services/renditions.service.ts): @softistx/alxia-media serves
// `GET /media/files/<key>/<size>` once one is stored, a 404 before.
export function mediaKinds(options: {
  limit: UploadLimit;
  // Who may read a `files` key (the `files` module's check).
  fileReader: FileReader;
  // False when no bucket is configured: every route answers 503.
  available: boolean;
  // The virus scanner (storage.scan.ts); without one nothing is scanned.
  scanning?: Scanning | undefined;
}) {
  // Whose upload a scan's verdict is about: the hooks before it let it in.
  const uploadOf = async (ctx: MediaRequires) => {
    const access = await accessOf(ctx);
    if (!access.ok) throw new Error("A scanned upload with no workspace");
    const { workspaceId, scope } = access;
    const principal = ctx.client ?? ctx.viewer;
    return {
      workspaceId,
      database: scope.mongo,
      actor: memberActor({
        accountId: access.accountId,
        name: principal?.name ?? "",
      }),
      target: { type: "WORKSPACE", id: workspaceId },
    };
  };
  const scan = (
    onUnavailable: "accept" | "refuse" | "member",
    recorded = false,
  ) =>
    scanOption<MediaRequires>(options.scanning, {
      // Only a signed-in member may send a file the scanner has not seen.
      onUnavailable:
        onUnavailable === "member"
          ? (ctx) => (!ctx.client && ctx.viewer ? "accept" : "refuse")
          : onUnavailable,
      uploadOf,
      recorded,
    });
  const write = async (ctx: MediaRequires) =>
    options.available ? authorizeWrite(ctx) : { code: "unavailable" };
  const read = async (ctx: MediaRequires) =>
    options.available ? authorizeRead(ctx) : { code: "unavailable" };
  const writeAvatar = async (ctx: MediaRequires) =>
    options.available ? authorizeAvatarWrite(ctx) : { code: "unavailable" };
  const writeLogo = async (ctx: MediaRequires) =>
    options.available ? authorizeLogoWrite(ctx) : { code: "unavailable" };
  const readLogo = async (ctx: MediaRequires, key: string) =>
    options.available ? authorizeLogoRead(ctx, key) : { code: "unavailable" };
  const readFile = async (ctx: MediaRequires, key: string) =>
    options.available
      ? authorizeFileRead(ctx, key, options.fileReader)
      : { code: "unavailable" };
  // The workspace quota, from the declared length and before the body is read
  // (so nothing is stored). A body that declares no length is counted at the
  // kind's largest. `addFile` decides for good; this only spares the upload.
  const quota = async (ctx: MediaRequires, upload: MediaUploadIntent) => {
    const access = await accessOf(ctx);
    if (!access.ok) return true;
    const needed = upload.declared ?? FILES_MAX_BYTES;
    const fits = await hasRoom(
      workspacesMongo(ctx.tenancy.core),
      access.workspaceId,
      needed,
    );
    return fits ? true : { code: "quota_exceeded", status: 413 };
  };
  const throttle = async (ctx: MediaRequires) => {
    const access = await accessOf(ctx);
    if (!access.ok) return true;
    const wait = await options.limit(
      `${access.accountId}:${access.workspaceId}`,
    );
    return wait === 0 ? true : wait;
  };
  return [
    defineMediaKind<MediaRequires>({
      name: "files",
      accept: "*",
      sizes: FILES_SIZES,
      maxBytes: FILES_MAX_BYTES,
      authorizeWrite: write,
      authorizeRead: readFile,
      throttle,
      quota,
      cacheControl: "private, no-cache",
      ...scan("member", true),
    }),
    // Not recorded: no node, no sweep, no quota (storix-api#94). Do not mount
    // this kind until a slice records avatars (or sweeps and counts them);
    // storage.media.spec.ts, services/files.add.refusals.service.spec.ts and
    // storage.access.ts still use it, so it stays mounted for now.
    defineMediaKind<MediaRequires>({
      name: "avatars",
      accept: ["image/jpeg", "image/png", "image/webp"],
      maxBytes: AVATARS_MAX_BYTES,
      authorizeWrite: writeAvatar,
      authorizeRead: read,
      throttle,
      cacheControl: "private, no-cache",
      keepOriginal: false,
      // Re-encoded, the original not kept: accepted while the scanner is down.
      ...scan("accept"),
      // Sizes are named by their side in pixels: 64 (small) and 256 (medium).
      ...withImageRendition({ sizes: [256, 64], minSide: 64 }),
    }),
    defineMediaKind<MediaRequires>({
      name: "logos",
      accept: ["image/jpeg", "image/png", "image/webp"],
      maxBytes: LOGOS_MAX_BYTES,
      authorizeWrite: writeLogo,
      authorizeRead: readLogo,
      throttle,
      cacheControl: "private, no-cache",
      ...scan("refuse"),
    }),
  ];
}
