// What a drop link's owner may set, and what one upload may be (plan §3.8).
export const MAX_DROP_FILES = 10_000;
export const DROP_UPLOADS_PER_HOUR = 30;

export interface DropOptions {
  maxFiles?: number | null | undefined;
  maxBytes?: number | null | undefined;
  accept?: readonly string[] | null | undefined;
}

export interface DropCaps {
  maxFiles?: number | null | undefined;
  maxBytes?: number | null | undefined;
  accept?: readonly string[] | undefined;
  received?: { files: number; bytes: number } | undefined;
}

export type DropCap = "accept" | "files" | "bytes";

const TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/([a-z0-9][a-z0-9!#$&^_.+-]*|\*)$/;

// The list as stored: lower case, trimmed, without repeats.
export const acceptList = (entries: readonly string[] | null | undefined) => [
  ...new Set((entries ?? []).map((entry) => entry.trim().toLowerCase())),
];

// The options a link of this mode and target cannot take, by field. A drop
// link is of a folder and counts no download; the caps are a drop link's alone.
export function dropIssues(
  target: { mode: "VIEW" | "DROP"; nodeType: string },
  options: DropOptions & { maxDownloads?: number | null | undefined },
): string[] {
  const { maxFiles, maxBytes, maxDownloads } = options;
  const accept = acceptList(options.accept);
  if (target.mode === "VIEW") {
    return [
      ...(maxFiles ? ["maxFiles"] : []),
      ...(maxBytes ? ["maxBytes"] : []),
      ...(accept.length > 0 ? ["accept"] : []),
    ];
  }
  return [
    ...(target.nodeType === "FOLDER" ? [] : ["mode"]),
    ...(maxDownloads ? ["maxDownloads"] : []),
    ...(maxBytes && !Number.isSafeInteger(maxBytes) ? ["maxBytes"] : []),
    ...(accept.every((entry) => TYPE.test(entry)) ? [] : ["accept"]),
  ];
}

// An empty list takes any type. An exact entry takes its type; `image/*` takes
// only types whose first bytes are checked (`sniffable`), so that a family
// cannot be passed by a declared type alone.
export function accepts(
  accept: readonly string[],
  type: string,
  sniffable: (type: string) => boolean,
): boolean {
  if (accept.length === 0) return true;
  return accept.some((entry) =>
    entry.endsWith("/*")
      ? type.startsWith(entry.slice(0, -1)) && sniffable(type)
      : entry === type,
  );
}

// The cap one more file of `size` bytes would pass, or null.
export function capPassed(link: DropCaps, size: number): DropCap | null {
  const received = link.received ?? { files: 0, bytes: 0 };
  if (link.maxFiles && received.files >= link.maxFiles) return "files";
  if (link.maxBytes && received.bytes + size > link.maxBytes) return "bytes";
  return null;
}
