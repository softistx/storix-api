import { linkUnavailable } from "../links.errors";

// How long a Redis call of a link may take: a client that is reconnecting
// queues its commands, and a visitor is refused rather than kept waiting.
export const REDIS_DEADLINE_MS = 750;

export function within<T>(work: Promise<T>, ms = REDIS_DEADLINE_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

// A link's limits and grants fail closed: a store that errs or does not answer
// in time refuses (503). Only the error's kind is logged: its message could
// carry a key.
export async function failClosed<T>(
  work: () => Promise<T>,
  ms = REDIS_DEADLINE_MS,
): Promise<T> {
  try {
    return await within(work(), ms);
  } catch (error) {
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(`storix-api: a share link check failed (${kind})`);
    throw linkUnavailable();
  }
}
