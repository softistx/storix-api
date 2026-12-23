import type { Context } from "@/http/context";
import type { VisitDeps, Visitor } from "./services";

// The header a link grant comes back in, on /graphql and /link-media.
export const LINK_GRANT_HEADER = "x-storix-link-grant";

export const visitDepsOf = (ctx: Context): VisitDeps => ({
  core: ctx.tenancy.core,
  databaseOf: (workspaceId) => ctx.members.databaseOf(workspaceId),
  gate: ctx.links,
});

export const visitorOf = (ctx: Context, token: string): Visitor => ({
  token,
  ip: ctx.ip ?? "unknown",
  grant: ctx.request.headers.get(LINK_GRANT_HEADER),
});
