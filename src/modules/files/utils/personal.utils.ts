import { ObjectId } from "mongodb";
import { fail } from "@/i18n/fail";
import { decodeCursor } from "@/modules/nodes/public";

// Where a row of a personal list sits, newest first.
export interface Position {
  date: Date;
  _id: ObjectId;
}

// The position an `after` cursor of this list names; null is the start.
export function positionOf(
  scope: string,
  after: string | null | undefined,
): Position | null {
  if (!after) return null;
  const [date, id] = decodeCursor(scope, after, 2);
  if (!(date instanceof Date) || !(id instanceof ObjectId)) {
    throw fail("validation.errors.invalid-cursor", {
      status: 400,
      field: "after",
    });
  }
  return { date, _id: id };
}
