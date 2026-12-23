import { invalidInput } from "@/i18n/fail";

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

// The origin a browser would send for this value, or null: https only (http
// for this machine), a host with no wildcard, and nothing else (no account,
// path, query or fragment).
export function exactOrigin(raw: string): string | null {
  const value = raw.trim();
  if (!/^https?:\/\/[^/\\?#@*\s]+\/?$/i.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const local = url.protocol === "http:" && LOCAL.has(url.hostname);
  return url.protocol === "https:" || local ? url.origin : null;
}

// The list as stored: normalised, repeats dropped. Every refused entry is an
// issue on its own path.
export function originsOf(raw: readonly string[]): string[] {
  const origins = raw.map(exactOrigin);
  const issues = origins.flatMap((origin, index) =>
    origin === null
      ? [
          {
            path: `allowedOrigins.${index}`,
            code: "client-apps.errors.origin" as const,
          },
        ]
      : [],
  );
  if (issues.length > 0) throw invalidInput(issues);
  return [...new Set(origins as string[])];
}
