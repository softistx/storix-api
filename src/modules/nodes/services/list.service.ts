import type { NodesMongo } from "../models";
import { type ListInput, narrowingOf, orderOf, pageNodes } from "../utils";
import { folderFor } from "./nodes.service";

// The nodes directly under a folder of the caller's tree, one page: filtered
// by type, family (any of), tags (all of) and the words of its name, sorted
// by name, date, size or kind, paged by cursor. A filter on family or tags
// leaves the folders out, as they have neither.
export async function listNodes(mongo: NodesMongo, input: ListInput) {
  const parent = await folderFor(
    mongo,
    input.parentId,
    input.accountId,
    "VIEWER",
  );
  const by = input.sort?.by ?? "NAME";
  const direction: 1 | -1 = input.sort?.direction === "DESC" ? -1 : 1;
  const narrowed = narrowingOf(input.filter);
  const order = orderOf(by, direction);
  const scope = JSON.stringify([
    parent.id,
    by,
    direction,
    ...narrowed.scope,
    // Added only when set, so the cursors of other listings keep their scope.
    ...(input.foldersOnly ? ["folders"] : []),
  ]);
  return pageNodes((query) => mongo.db.nodes.findMany(query), {
    base: [
      { parentId: parent._id, trashedAt: null },
      ...narrowed.clauses,
      ...(input.foldersOnly ? [{ type: "FOLDER" }] : []),
      // A folder has no blob key, so it stays.
      ...(input.without?.length
        ? [{ blobKey: { $nin: [...input.without] } }]
        : []),
    ],
    order,
    scope,
    first: input.first,
    after: input.after,
  });
}

// The nodes directly under a folder, one page by name, for a reader whose
// right to the folder is already proved (a share link's visitor). `scope`
// binds the cursor to that reader.
export async function listChildren(
  mongo: NodesMongo,
  input: {
    parent: unknown;
    scope: string;
    first: number;
    after?: string | null | undefined;
    // Blob keys whose files are left out.
    without?: readonly string[] | undefined;
  },
) {
  return pageNodes((query) => mongo.db.nodes.findMany(query), {
    base: [
      { parentId: input.parent, trashedAt: null },
      ...(input.without?.length
        ? [{ blobKey: { $nin: [...input.without] } }]
        : []),
    ],
    order: orderOf("NAME", 1),
    scope: input.scope,
    first: input.first,
    after: input.after,
  });
}
