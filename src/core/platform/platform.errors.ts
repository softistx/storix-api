import { defineCodes } from "@softistx/alxia-i18n";
import {
  OperatorError,
  type OperatorErrorCode,
} from "@softistx/alxia-operators";
import { InvalidCursorError } from "@softistx/mongo";
import type { ErrorCode } from "@/i18n/codes";
import { fail } from "@/i18n/fail";

// The platform console (src/core/platform). `not-found` is also the answer for
// someone who is no operator, so the console is told from no other address.
export const platform = defineCodes("platform", [
  "not-found",
  "forbidden",
  "already-operator",
  "last-owner",
  "account-not-found",
  "account-disabled",
  "email-invalid",
  "role-invalid",
  "email-not-verified",
  "email-mismatch",
  "invitation-invalid",
  "invitation-not-pending",
  "invite-too-soon",
  "pending-invitations-limit",
  "accounts-timeout",
]);

export const notOperator = () =>
  fail("platform.errors.not-found", { status: 404 });

export const operatorForbidden = () =>
  fail("platform.errors.forbidden", { status: 403 });

export const ownerNotFound = () =>
  fail("platform.errors.account-not-found", {
    status: 404,
    field: "ownerEmail",
  });

export const ownerDisabled = () =>
  fail("platform.errors.account-disabled", {
    status: 409,
    field: "ownerEmail",
  });

const CODE_OF: Record<OperatorErrorCode, ErrorCode> = {
  FORBIDDEN: "platform.errors.forbidden",
  NOT_FOUND: "platform.errors.not-found",
  ALREADY_OPERATOR: "platform.errors.already-operator",
  LAST_OWNER: "platform.errors.last-owner",
  ACCOUNT_NOT_FOUND: "platform.errors.account-not-found",
  ACCOUNT_DISABLED: "platform.errors.account-disabled",
  EMAIL_INVALID: "platform.errors.email-invalid",
  ROLE_INVALID: "platform.errors.role-invalid",
  EMAIL_NOT_VERIFIED: "platform.errors.email-not-verified",
  EMAIL_MISMATCH: "platform.errors.email-mismatch",
  INVITATION_INVALID: "platform.errors.invitation-invalid",
  INVITATION_NOT_PENDING: "platform.errors.invitation-not-pending",
  INVITE_TOO_SOON: "platform.errors.invite-too-soon",
  PENDING_INVITATIONS_LIMIT: "platform.errors.pending-invitations-limit",
  TENANT_SUSPENDED: "workspaces.errors.suspended",
  ACCOUNTS_TIMEOUT: "platform.errors.accounts-timeout",
};

// A refusal of the package, or of the log's cursor, as the API words it; any
// other error as it is.
export function platformRefusal(error: unknown): unknown {
  if (error instanceof InvalidCursorError) {
    return fail("validation.errors.invalid-cursor", {
      status: 400,
      field: "after",
    });
  }
  if (!(error instanceof OperatorError)) return error;
  const { code, status, retryAfter } = error;
  const refusal = fail(CODE_OF[code], {
    status,
    // Its message names the wait; the other codes take no parameter.
    ...(code === "INVITE_TOO_SOON" && {
      params: { minutes: Math.max(1, Math.ceil((retryAfter ?? 60) / 60)) },
    }),
  });
  if (retryAfter !== undefined) refusal.extensions["retryAfter"] = retryAfter;
  return refusal;
}
