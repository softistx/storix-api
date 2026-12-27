import type { Context } from "@/http/context";
import type { Guarded } from "../access";
import { memberActor } from "../audit";
import { workspacesMongo } from "./models";
import { updateProfile } from "./services";
import { assertLogoStored, dropLogo, view } from "./utils";
import { notFound } from "./workspaces.errors";
import { checkedChanges, type WorkspaceChanges } from "./workspaces.rules";

// What `updateWorkspace` and `renameWorkspace` share, after their guard: the
// checks, the write, the previous logo's deletion and the audit entries.
export async function changeWorkspace(
  ctx: Context,
  { principal, scope }: Guarded,
  changes: WorkspaceChanges,
) {
  const patch = checkedChanges(changes);
  const { id } = scope.tenant;
  if (Object.keys(patch).length === 0) return view(scope.tenant, scope.member);
  if (patch.logoKey) await assertLogoStored(ctx.media, id, patch.logoKey);
  const core = workspacesMongo(ctx.tenancy.core);
  const before = await updateProfile(core, id, patch);
  if (!before) throw notFound();
  const after = { ...before, ...patch };
  if (before.logoKey && before.logoKey !== after.logoKey) {
    await dropLogo(ctx.media, id, before.logoKey);
  }
  const entry = {
    workspaceId: id,
    actor: memberActor(principal),
    target: { type: "WORKSPACE" as const, id, name: after.name },
    ip: ctx.ip,
  };
  if (patch.name !== undefined) {
    await ctx.audit.record({
      ...entry,
      action: "workspace.rename",
      meta: { from: before.name, to: after.name },
    });
  }
  if (patch.logoKey !== undefined || patch.iconName !== undefined) {
    await ctx.audit.record({
      ...entry,
      action: "workspace.picture",
      meta: {
        logo: after.logoKey !== null,
        icon: after.iconName ?? "",
      },
    });
  }
  return view({ ...scope.tenant, ...after }, scope.member);
}
