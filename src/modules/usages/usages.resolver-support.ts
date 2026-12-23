import { requireNodeAccess } from "@/core/access";
import { memberActor } from "@/core/audit";
import type { Context } from "@/http/context";
import { forbidden } from "@/i18n/fail";
import { usagesMongo } from "./models";

// Only a client app writes a reference: it is the app's own record.
export async function writing(ctx: Context) {
  const { principal, scope } = await requireNodeAccess(ctx, "nodes:manage");
  if (!ctx.client) throw forbidden();
  return {
    writer: { app: ctx.client.bindingId, accountId: principal.accountId },
    apps: new Map([[ctx.client.bindingId, ctx.client.name]]),
    mongo: usagesMongo(scope.mongo),
    done: {
      workspaceId: scope.tenant.id,
      actor: memberActor(principal),
      ip: ctx.ip,
      auditor: ctx.audit,
    },
  };
}
