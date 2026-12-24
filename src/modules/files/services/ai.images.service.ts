import type { ImagePart } from "@softistx/ai-core";
import { type MediaBucket, mediaPlace } from "@softistx/alxia-media";
import { renderPdfPage } from "@softistx/image/pdf";
import { FILES_MAX_BYTES } from "@/core/storage";
import type { FilesMongo } from "../models";
import { AI_MAX_PAGES, AI_PAGE_WIDTH, aiKindOf } from "../rules";
import { readHead } from "../utils";

// What is sent of a blob, and nothing else: a picture's `preview` rendition or
// the first pages of a PDF without text. `nothing`: there is nothing to send;
// `later`: not ready yet, the blob stays unmarked.
export type AiPictures =
  | { kind: "images"; images: ImagePart[] }
  | { kind: "nothing" }
  | { kind: "later" };

// A picture still without its preview this long after it arrived has none.
const PREVIEW_WAIT_MS = 24 * 60 * 60 * 1000;

const imagePart = (mediaType: string, bytes: Uint8Array): ImagePart => ({
  type: "image",
  source: {
    kind: "base64",
    mediaType,
    data: Buffer.from(bytes).toString("base64"),
  },
});

async function bytesAt(
  bucket: MediaBucket,
  workspaceId: string,
  key: string,
  size?: "preview",
): Promise<Uint8Array | null> {
  const place = mediaPlace("files", `workspaces/${workspaceId}`);
  const opened = await bucket.open({
    key: size ? place(key, size) : place(key),
  });
  if (!opened) return null;
  return (await readHead(opened.stream, FILES_MAX_BYTES)).bytes;
}

async function pagesOf(bytes: Uint8Array): Promise<ImagePart[]> {
  const images: ImagePart[] = [];
  let pages = 1;
  for (let page = 1; page <= Math.min(pages, AI_MAX_PAGES); page++) {
    const drawn = await renderPdfPage(bytes.slice(), {
      page,
      width: AI_PAGE_WIDTH,
      format: "jpeg",
      quality: 80,
    });
    pages = drawn.source.pages;
    images.push(imagePart(drawn.contentType, drawn.bytes));
  }
  return images;
}

export async function aiPictures(
  deps: { bucket: MediaBucket; mongo: FilesMongo },
  workspaceId: string,
  blob: {
    _id: { getTimestamp(): Date };
    key: string;
    size: number;
    mimeType: string;
  },
): Promise<AiPictures> {
  const kind = aiKindOf(blob.mimeType);
  if (kind === "image") {
    const bytes = await bytesAt(deps.bucket, workspaceId, blob.key, "preview");
    if (bytes) {
      return { kind: "images", images: [imagePart("image/webp", bytes)] };
    }
    const age = Date.now() - blob._id.getTimestamp().getTime();
    return { kind: age > PREVIEW_WAIT_MS ? "nothing" : "later" };
  }
  if (kind !== "pdf" || blob.size > FILES_MAX_BYTES) return { kind: "nothing" };
  const text = await deps.mongo.db.fileTexts.findFirst({ key: blob.key });
  if (!text) return { kind: "later" };
  if (text.status !== "none") return { kind: "nothing" };
  const bytes = await bytesAt(deps.bucket, workspaceId, blob.key);
  if (!bytes) return { kind: "nothing" };
  return { kind: "images", images: await pagesOf(bytes) };
}
