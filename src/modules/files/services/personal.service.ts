import type { ObjectId } from "mongodb";
import type { NodeDoc } from "@/modules/nodes/public";
import { encodeCursor } from "@/modules/nodes/public";
import type { FilesMongo } from "../models";
import { type Position, positionOf } from "../utils";

// What a member's personal lists (favourites, recents) have in common: a row
// points at a node and sits at a position `[date, _id]`, newest first. A row
// whose node is trashed, gone or no longer the caller's to read is skipped
// when the list is read, not deleted: a trash or an unshare writes nothing
// here, and a restore brings the row back (plan §3.3).

export interface Row {
  _id: ObjectId;
  nodeId: ObjectId;
  // The sort date: when it was starred, or last opened.
  date: Date;
}

export interface PersonalPage {
  items: NodeDoc[];
  // The sort date of each item, in step with `items`: when it was starred, or
  // last opened.
  dates: Date[];
  endCursor: string | null;
}

// How many rows one read looks at. Rows that no longer count are skipped, so
// a page may take several reads; each is bounded.
const BATCH = 100;

// How many reads one page takes at most (so `BATCH * MAX_READS` rows looked
// at). A list buried under dead rows (trashed, gone) answers a short page with
// a cursor at the last row looked at, instead of scanning them all; the next
// page goes on from there.
export const MAX_READS = 20;

// The newest-first rows of an account after a position (`null` is the start),
// at most `limit`.
export type Fetch = (after: Position | null, limit: number) => Promise<Row[]>;

interface PageInput {
  // Binds the cursor to its list and account.
  scope: string;
  accountId: string;
  first: number;
  after: string | null | undefined;
  fetch: Fetch;
  // Recents are files only; favourites are any node.
  filesOnly: boolean;
}

export async function personalPage(
  mongo: FilesMongo,
  input: PageInput,
): Promise<PersonalPage> {
  const { items, resume } = await scan(mongo, input);
  const page = items.slice(0, input.first);
  const tail = page.at(-1);
  const next = items.length > input.first ? tail?.row : resume;
  return {
    items: page.map(({ node }) => node),
    dates: page.map(({ row }) => row.date),
    endCursor: next ? encodeCursor(input.scope, [next.date, next._id]) : null,
  };
}

// The rows that still count, one more than a page holds when there are more.
// `resume` is set when the scan stopped on its cap with rows maybe left.
async function scan(mongo: FilesMongo, input: PageInput) {
  let position = positionOf(input.scope, input.after);
  const items: { node: NodeDoc; row: Row }[] = [];
  let resume: Position | null = null;
  for (let reads = 0; ; reads++) {
    if (reads === MAX_READS) {
      resume = position;
      break;
    }
    const rows = await input.fetch(position, BATCH);
    if (rows.length === 0) break;
    const nodes = await mongo.db.nodes.findMany({
      filter: {
        _id: { $in: rows.map((row) => row.nodeId) },
        ownerId: input.accountId,
        trashedAt: null,
        ...(input.filesOnly && { type: "FILE" as const }),
      },
    });
    const byId = new Map(nodes.map((node) => [node.id, node]));
    for (const row of rows) {
      const node = byId.get(row.nodeId.toHexString());
      if (node) items.push({ node, row });
      if (items.length > input.first) break;
    }
    const last = rows.at(-1);
    if (items.length > input.first || rows.length < BATCH || !last) break;
    position = { date: last.date, _id: last._id };
  }
  return { items, resume };
}
