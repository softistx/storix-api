import type { Operator } from "@softistx/alxia-operators";
import DataLoader from "dataloader";
import type { Context } from "@/http/context";
import { requireAccountSession } from "../../access";
import { workspacesMongo } from "../../workspaces";
import { PlatformWorkspaces } from "../services";
import {
  type LogEntryView,
  logActorOf,
  operatorsByActor,
  operatorView,
} from "../utils";

// One loader of each per request, so a page of the log reads the operators
// once and its workspaces together. Reached only through `platformLog`, whose
// guard has passed. Nothing is cached across loads (`cache: false`).
const operators = new WeakMap<
  object,
  DataLoader<string, Operator | undefined>
>();

type Found = Awaited<ReturnType<PlatformWorkspaces["ofMany"]>>;
const workspaces = new WeakMap<
  object,
  DataLoader<string, ReturnType<Found["get"]>>
>();

// `PlatformLogEntry.operator`.
export async function operatorOfEntry(entry: LogEntryView, ctx: Context) {
  let loader = operators.get(ctx);
  if (!loader) {
    loader = new DataLoader(
      async (actors: readonly string[]) => {
        const found = operatorsByActor(await ctx.operators.list());
        return actors.map((actor) => found.get(actor));
      },
      { cache: false },
    );
    operators.set(ctx, loader);
  }
  const operator = await loader.load(entry.actor);
  return operator ? operatorView(operator) : null;
}

// `PlatformLogEntry.workspace`.
export async function workspaceOfEntry(entry: LogEntryView, ctx: Context) {
  if (entry.tenantId === null) return null;
  let loader = workspaces.get(ctx);
  if (!loader) {
    // It only reads: the actor names no write.
    const service = new PlatformWorkspaces(
      workspacesMongo(ctx.tenancy.core),
      ctx.operators.log,
      logActorOf(requireAccountSession(ctx)),
    );
    loader = new DataLoader(
      async (ids: readonly string[]) => {
        const found = await service.ofMany(ids);
        return ids.map((id) => found.get(id));
      },
      { cache: false },
    );
    workspaces.set(ctx, loader);
  }
  return (await loader.load(entry.tenantId)) ?? null;
}
