import { invalidInputOf } from "@softistx/graphql-validation";
import { GraphQLError } from "graphql";
import { refusalError, refusalHeaders } from "@/http/refusal";
import { translate } from "@/i18n/fail";

// The HTTP answer of a refusal under /public: its status, its headers and the
// body /graphql would give. Anything else is thrown on, as the internal error
// it is.
export function refusalOf(error: unknown) {
  if (!(error instanceof GraphQLError)) throw error;
  const cause = error.originalError;
  if (cause && !(cause instanceof GraphQLError)) {
    const converted = invalidInputOf(error, { translate });
    if (converted === error) throw cause;
    return answer(converted);
  }
  return answer(invalidInputOf(error, { translate }));
}

function answer(error: GraphQLError) {
  const { status, body } = refusalError(error);
  return { status, body, headers: publicHeaders(error) };
}

// The headers of a refusal, `Retry-After` among them when it says how long.
export function publicHeaders(error: GraphQLError): [string, string][] {
  const { retryAfter } = error.extensions;
  const headers = refusalHeaders(error);
  return typeof retryAfter === "number"
    ? [...headers, ["retry-after", String(retryAfter)]]
    : headers;
}
