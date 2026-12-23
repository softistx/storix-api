// The content types an upload may take (a drop link's `accept`, a scoped
// token's): exact types, or a family such as `image/*`.
const TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/([a-z0-9][a-z0-9!#$&^_.+-]*|\*)$/;

// The list as stored: lower case, trimmed, without repeats.
export const acceptList = (entries: readonly string[] | null | undefined) => [
  ...new Set((entries ?? []).map((entry) => entry.trim().toLowerCase())),
];

// Whether every entry of a stored list is a type or a family.
export const acceptable = (list: readonly string[]): boolean =>
  list.every((entry) => TYPE.test(entry));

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
