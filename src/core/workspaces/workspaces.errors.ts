import { defineCodes } from "@softistx/alxia-i18n";
import { fail, invalidInput } from "@/i18n/fail";

// The workspaces (src/core/workspaces). `not-found` is also the answer for a
// workspace the caller is not a member of, so none is told from an unknown one.
export const workspaces = defineCodes("workspaces", [
  "not-found",
  // 400: a workspace operation without the `x-storix-workspace` header.
  "workspace-required",
  "slug-taken",
  // 409: the change would leave the workspace without an owner.
  "last-owner",
  // 403: a write in a workspace the platform's operators suspended.
  "suspended",
  // 400: a logo and an icon given together.
  "logo-and-icon",
  // 404: a `logoKey` no logo of this workspace was uploaded under.
  "logo-not-found",
]);

// The module's refusals (the codes above).
export const slugTaken = () =>
  fail("workspaces.errors.slug-taken", { status: 409, field: "slug" });

export const notFound = () =>
  fail("workspaces.errors.not-found", { status: 404 });

export const suspended = () =>
  fail("workspaces.errors.suspended", { status: 403 });

export const blankName = () =>
  invalidInput([
    { path: "name", code: "validation.errors.too-short", params: { min: 1 } },
  ]);

export const logoAndIcon = () =>
  fail("workspaces.errors.logo-and-icon", { status: 400 });

export const logoNotFound = () =>
  fail("workspaces.errors.logo-not-found", { status: 404, field: "logoKey" });

export const invalidIconName = () =>
  invalidInput([
    { path: "iconName", code: "validation.errors.invalid-format" },
  ]);

// A slug shaped like an id would be read as one.
export const idLikeSlug = () =>
  invalidInput([{ path: "slug", code: "validation.errors.invalid-format" }]);
