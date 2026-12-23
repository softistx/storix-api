import { defineCodes } from "@softistx/alxia-i18n";
import { fail } from "@/i18n/fail";

// The share links of a workspace's nodes (src/modules/links).
export const links = defineCodes("links", [
  // 404: no link with this id that the caller may manage (an unknown id,
  // another workspace's link and a revoked one asked to change are one answer).
  "not-found",
  // 400: the link would break the workspace's link policy: an expiry further
  // than `linkMaxDays` (field `expiresAt`), or no password while the workspace
  // requires one (field `password`).
  "policy",
]);

// The module's refusals (the codes above).
export const linkNotFound = () =>
  fail("links.errors.not-found", { status: 404 });
export const againstPolicy = (field: "expiresAt" | "password") =>
  fail("links.errors.policy", { status: 400, field });
