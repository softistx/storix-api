import { z } from "zod";
import { TOKEN_PREFIX } from "@/modules/client-apps/public";

// The token of `Authorization: Bearer stxt_…`, or "" when there is none. It is
// the one credential a public request has: no cookie is read.
export function bearerOf(header: string | null): string {
  const match = /^Bearer +(\S+) *$/i.exec(header ?? "");
  const token = match?.[1] ?? "";
  return token.startsWith(TOKEN_PREFIX) ? token : "";
}

const persistedBody = z.strictObject({
  id: z.string().min(1).max(100),
  variables: z.record(z.string(), z.unknown()).nullish(),
});

// The body of a public GraphQL request: a persisted operation's id and its
// variables, and nothing else (a `query` is refused with the rest).
export function persistedCall(
  body: unknown,
  operations: Readonly<Record<string, string>>,
): { source: string; variables: Record<string, unknown> } | null {
  const parsed = persistedBody.safeParse(body);
  if (!parsed.success) return null;
  const { id, variables } = parsed.data;
  const source = Object.hasOwn(operations, id) ? operations[id] : undefined;
  return source ? { source, variables: variables ?? {} } : null;
}
