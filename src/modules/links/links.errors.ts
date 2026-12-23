import { defineCodes } from "@softistx/alxia-i18n";
import { fail, invalidInput } from "@/i18n/fail";
import { dropIssues } from "./rules";

// The share links of a workspace's nodes (src/modules/links).
export const links = defineCodes("links", [
  // 404: no link with this id that the caller may manage (an unknown id,
  // another workspace's link and a revoked one asked to change are one answer).
  // For a visitor: every reason a link opens nothing (docs/development.md,
  // "Share links"), so that none can be told apart.
  "not-found",
  // 400: the link would break the workspace's link policy: an expiry further
  // than `linkMaxDays` (field `expiresAt`), or no password while the workspace
  // requires one (field `password`).
  "policy",
  // 403: the link asks for a password, and none or a wrong one was given.
  "password",
  // 429: too many wrong passwords; `extensions.retryAfter` in seconds.
  "locked",
  // 503: a limit or a grant cannot be checked (Redis), so nothing opens.
  "unavailable",
  // 409: the upload would pass one of the drop link's caps, or is not of a type
  // it takes. No figure is given.
  "drop-limit",
  // 409: the drop link's folder cannot take files (the workspace is full).
  "drop-closed",
]);

// The module's refusals (the codes above).
export const linkNotFound = () =>
  fail("links.errors.not-found", { status: 404 });
export const againstPolicy = (field: "expiresAt" | "password") =>
  fail("links.errors.policy", { status: 400, field });
export const wrongPassword = () =>
  fail("links.errors.password", { status: 403, field: "password" });
export const linkUnavailable = () =>
  fail("links.errors.unavailable", { status: 503 });
export function linkLocked(retryAfter: number) {
  const error = fail("links.errors.locked", {
    params: { minutes: Math.max(1, Math.ceil(retryAfter / 60)) },
    status: 429,
  });
  error.extensions["retryAfter"] = retryAfter;
  return error;
}
export const dropLimit = () => fail("links.errors.drop-limit", { status: 409 });
export const dropClosed = () =>
  fail("links.errors.drop-closed", { status: 409 });

// 400 for the options the link's mode and target cannot take.
export function checkDrop(...args: Parameters<typeof dropIssues>): void {
  const issues = dropIssues(...args).map((path) => ({
    path,
    code: "validation.errors.invalid" as const,
  }));
  if (issues.length > 0) throw invalidInput(issues);
}
