import { OperatorError, type Permission } from "@softistx/alxia-operators";
import type { Context } from "@/http/context";
import { requireAccountSession } from "../access";
import { workspacesMongo } from "../workspaces";
import {
  notOperator,
  operatorForbidden,
  platformRefusal,
} from "./platform.errors";
import { PlatformWorkspaces } from "./services";
import { accountKeyOf, logActorOf } from "./utils";

// The guard of every console resolver, called first: a session (401), then an
// operator whose role holds `permission`. Anyone who is no operator is answered
// 404; an operator whose role is too low, 403.
export async function requireOperator(ctx: Context, permission: Permission) {
  const principal = requireAccountSession(ctx);
  const account = accountKeyOf(principal);
  try {
    await ctx.operators.require(account, permission);
  } catch (error) {
    if (error instanceof OperatorError && error.code === "FORBIDDEN") {
      throw (await ctx.operators.roleOf(account)) === null
        ? notOperator()
        : operatorForbidden();
    }
    throw platformRefusal(error);
  }
  return { principal, account };
}

// `manage` for a sensitive write: an OWNER who proved who they are recently.
export async function requireFreshManager(ctx: Context) {
  const caller = await requireOperator(ctx, "manage");
  ctx.identity.assertFresh(caller.principal);
  return caller;
}

// The package's refusals as the API's own.
export async function answered<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw platformRefusal(error);
  }
}

// The workspace console behind the guard.
export async function platformWorkspaces(
  ctx: Context,
  permission: Permission,
): Promise<PlatformWorkspaces> {
  const { principal } = await requireOperator(ctx, permission);
  return new PlatformWorkspaces(
    workspacesMongo(ctx.tenancy.core),
    ctx.operators.log,
    logActorOf(principal),
  );
}
