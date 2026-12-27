// What a part printed may be kept by a log: no URL, address or host in it.
const HIDDEN: readonly (readonly [RegExp, string])[] = [
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`]+/gi, "<url>"],
  [/[^\s"'<>(),;:/]+@[A-Za-z0-9.-]+/g, "<address>"],
  [/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, "<ip>"],
  [/\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{0,4}\b/gi, "<ip>"],
  [/\b(getaddrinfo \S+) [^\s:]+/g, "$1 <host>"],
  [/\b[a-z0-9][a-z0-9.-]*:\d{2,5}\b/gi, "<host>"],
];

export const redact = (text: string) =>
  HIDDEN.reduce((out, [match, to]) => out.replace(match, to), text);

export function safeError(error: unknown): string {
  if (!(error instanceof Error)) return redact(String(error)).slice(0, 500);
  const code = "code" in error ? `${String(error.code)}: ` : "";
  return `${code}${redact(error.message)}`.slice(0, 500);
}
