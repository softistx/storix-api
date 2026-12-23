import { invalidInput } from "@/i18n/fail";
import { checkName } from "@/modules/nodes/public";

// An app's name is also its folder's, so it follows the rules of a node's name.
export function appNameOf(raw: string): string {
  const checked = checkName(raw);
  if ("name" in checked) return checked.name;
  throw invalidInput([
    {
      path: "input.name",
      code: checked.issue,
      ...(checked.issue === "validation.errors.too-short" && {
        params: { min: 1 },
      }),
    },
  ]);
}
