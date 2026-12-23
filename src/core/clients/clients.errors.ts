import { defineCodes } from "@softistx/alxia-i18n";
import { fail } from "@/i18n/fail";
import { MAX_BINDINGS } from "./scopes";

// Machine clients bound to a workspace (src/core/clients and its module).
export const clientApps = defineCodes("client-apps", [
  // 403: no live binding lets this client act in the named workspace.
  "not-bound",
  // 403: the operation or route is not open to this client.
  "forbidden",
  // 404: the workspace has no such client app.
  "not-found",
  // 409: the client app changed since the version given.
  "conflict",
  // 409: this client id is already bound to the workspace.
  "already-bound",
  // 409: the workspace holds its maximum of client apps.
  "limit",
  // 400: not an exact https origin (http for localhost only).
  "origin",
]);

export const notBound = () =>
  fail("client-apps.errors.not-bound", { status: 403 });
// `field` is the schema field a client's operation was refused for.
export const clientForbidden = (field?: string) =>
  fail("client-apps.errors.forbidden", {
    status: 403,
    ...(field && { params: { field } }),
  });
export const clientAppNotFound = () =>
  fail("client-apps.errors.not-found", { status: 404 });
export const clientAppConflict = () =>
  fail("client-apps.errors.conflict", { status: 409 });
export const alreadyBound = () =>
  fail("client-apps.errors.already-bound", { status: 409, field: "clientId" });
export const tooManyClientApps = () =>
  fail("client-apps.errors.limit", {
    status: 409,
    params: { max: MAX_BINDINGS },
  });
