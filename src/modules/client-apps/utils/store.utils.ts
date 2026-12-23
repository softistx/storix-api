import { tokensUnavailable } from "@/core/clients";
import { REDIS_DEADLINE_MS, within } from "@/core/shared/deadline.utils";

// A call to the token store that refuses (503) when it errs or is late. Only the
// error's kind is logged: its message could carry a key.
export async function failClosed<T>(
  work: () => Promise<T>,
  ms = REDIS_DEADLINE_MS,
): Promise<T> {
  try {
    return await within(work(), ms);
  } catch (error) {
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(`storix-api: the token store failed (${kind})`);
    throw tokensUnavailable();
  }
}
