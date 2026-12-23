import { defineCodes } from "@softistx/alxia-i18n";
import { NotifyError } from "@softistx/notify";
import { fail } from "@/i18n/fail";

export const notifications = defineCodes("notifications", [
  "push-unavailable",
  "invalid-subscription",
]);

// Web Push has no key pair here.
export const pushUnavailable = () =>
  fail("notifications.errors.push-unavailable", { status: 503 });

export const invalidSubscription = () =>
  fail("notifications.errors.invalid-subscription", {
    status: 400,
    field: "endpoint",
  });

// The package's refusals as this API's errors; anything else is passed on.
export function refusalOf(error: unknown): unknown {
  if (!(error instanceof NotifyError)) return error;
  if (error.code === "push-unavailable") return pushUnavailable();
  if (error.code === "invalid-subscription") return invalidSubscription();
  return error;
}
