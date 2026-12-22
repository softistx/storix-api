import { JanusError, StoreFailure } from "@softistx/janus";
import type { GraphQLError } from "graphql";
import { fail, forbidden } from "@/i18n/fail";

// janus's errors as the API answers them, for the directory and the
// invitations. A code says what the client can act on.
export const unavailable = () =>
  fail("identity.errors.unavailable", { status: 503 });

export const stepUpRequired = () =>
  fail("auth.errors.step-up-required", { status: 403 });

export const emailUnverified = () =>
  fail("identity.errors.email-unverified", { status: 403 });

// janus's error as the API answers it, or undefined for one it does not
// answer (a wiring mistake, which graxia masks as a 500).
export function fromJanus(error: JanusError): GraphQLError | undefined {
  switch (error.code) {
    // Two writes of one account at once: the next request goes through.
    case "VERSION_CONFLICT":
      return unavailable();
    case "USER_INACTIVE":
    case "NOT_FOUND":
      return forbidden();
    default:
      return undefined;
  }
}

// Runs a call to janus, its refusals as the API says them. A store that cannot
// answer is 503, never an anonymous answer.
export async function authCall<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof StoreFailure) throw unavailable();
    if (error instanceof JanusError) throw fromJanus(error) ?? error;
    throw error;
  }
}
