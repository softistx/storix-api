import { defineCodes } from "@softistx/alxia-i18n";
import { fail } from "@/i18n/fail";

// The AI settings' refusals.
export const ai = defineCodes("ai", ["disabled"]);

// 400: the server has no AI provider, so no workspace can turn the reading on.
export const aiDisabled = () =>
  fail("ai.errors.disabled", { status: 400, field: "aiEnabled" });
