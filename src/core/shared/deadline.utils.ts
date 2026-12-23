// How long a Redis call that guards an access may take: a client that is
// reconnecting queues its commands, and the caller is refused rather than kept
// waiting.
export const REDIS_DEADLINE_MS = 750;

export function within<T>(work: Promise<T>, ms = REDIS_DEADLINE_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
