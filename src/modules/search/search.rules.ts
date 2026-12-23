import { searchWords } from "@softistx/mongo/search";

// The rule of a search query that needs no database.

export const MIN_QUERY_LENGTH = 2;

// The query as searched: trimmed, its runs of spaces made one. Null when it is
// too short or holds no letter nor digit.
export function checkQuery(raw: string): string | null {
  const query = raw.trim().replace(/\s+/g, " ");
  if (query.length < MIN_QUERY_LENGTH) return null;
  return searchWords(query).length === 0 ? null : query;
}
