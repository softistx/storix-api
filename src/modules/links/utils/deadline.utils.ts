import { REDIS_DEADLINE_MS, within } from "@/core/shared/deadline.utils";
import { linkUnavailable } from "../links.errors";

export { REDIS_DEADLINE_MS, within };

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
