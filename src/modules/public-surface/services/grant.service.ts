import { tokenInvalid } from "@/core/clients";
import { hashToken } from "@/core/shared/secrets.utils";
import type { Limits } from "@/http/rate-limits";
import {
  resolveToken,
  type TokenDeps,
  type TokenMode,
} from "@/modules/client-apps/public";
import type { NodesMongo } from "@/modules/nodes/public";
import { bearerOf } from "../public-surface.rules";

export interface GrantDeps extends TokenDeps {
  limits: Limits;
}

export interface Caller {
  token: string;
  origin: string;
}

// The caller's token and origin, counted against the token: its address is
// counted by the route, before this. The limit refuses when it cannot be
// checked.
export async function admit(
  deps: GrantDeps,
  request: Request,
): Promise<Caller> {
  const token = bearerOf(request.headers.get("authorization"));
  if (!token) throw tokenInvalid();
  await deps.limits.publicToken(hashToken(token));
  return { token, origin: request.headers.get("origin") ?? "" };
}

// What one request may do: the token checked again for `mode` and `nodeId`
// (the token's folder when left out), and the workspace it reaches.
export async function grantFor(
  deps: GrantDeps,
  caller: Caller,
  mode: TokenMode,
  nodeId?: string,
) {
  const record = await resolveToken(deps, { ...caller, mode, nodeId });
  const database = await deps.databaseOf(record.workspaceId);
  return {
    ...record,
    hash: hashToken(caller.token),
    database,
    nodes: database as NodesMongo,
  };
}

export type Grant = Awaited<ReturnType<typeof grantFor>>;
