import { tryObjectId } from "@softistx/mongo";
import type { Context } from "@/http/context";
import { fail } from "@/i18n/fail";
import {
  decodeCursor,
  roleNodeOf,
  rolesLoadersOf,
} from "@/modules/nodes/public";
import { reaches } from "@/modules/shares/public";
import { linkLoadersOf } from "./data-loaders";
import { linkView } from "./utils";

// The id a `shareLinks` page starts after, from its cursor.
export const afterOf = (scope: string, after: string): string => {
  const [id] = decodeCursor(scope, after, 1);
  if (!tryObjectId(String(id))) {
    throw fail("validation.errors.invalid-cursor", {
      status: 400,
      field: "after",
    });
  }
  return String(id);
};

// The links of a node, for its owner and editors only.
export const linksOf = async (
  node: Parameters<typeof roleNodeOf>[0],
  _: unknown,
  ctx: Context,
) => {
  const roles = await rolesLoadersOf(ctx);
  const role = await roles.roles.load(roleNodeOf(node));
  if (!role || !reaches(role, "EDITOR")) return [];
  const loaders = await linkLoadersOf(ctx);
  return (await loaders.onNode.load(node.id)).map((link) => linkView(link));
};
