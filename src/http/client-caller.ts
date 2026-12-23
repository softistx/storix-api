import { store } from "../config/tenancy";
import type { TenancyPort, WorkspaceScope } from "../core/access";
import {
  type ClientAccess,
  type ClientCaller,
  clientForbidden,
  clientOwner,
  liveBinding,
  notBound,
  touchBinding,
} from "../core/clients";
import type { Limits } from "./rate-limits";

// The paths a client app may call at all; what it may do on them is decided by
// the allow-list (src/core/clients/allow-list.ts).
const open = (path: string) =>
  path === "/graphql" || path.startsWith("/media/");

// A machine request: its rate limit, then the live binding of its client to the
// workspace it names, as a person names theirs. An unknown workspace, a missing
// header, no binding, a disabled and a revoked one are the same refusal.
export async function clientAccessOf(
  request: Request,
  caller: ClientCaller,
  { limits, tenancy }: { limits: Limits; tenancy: TenancyPort },
): Promise<ClientAccess> {
  if (!open(new URL(request.url).pathname)) throw clientForbidden();
  await limits.clientRequest(caller.clientId);

  const ref = request.headers.get(store.header)?.trim();
  const workspace = ref ? await store.resolve(ref) : undefined;
  if (!workspace) throw notBound();
  const binding = await liveBinding(
    tenancy.core,
    workspace.id,
    caller.clientId,
  );
  if (!binding) throw notBound();
  void touchBinding(tenancy.core, binding);

  const accountId = clientOwner(binding.id);
  const database = (await store.databaseOf(workspace.id)) as unknown as {
    as(actor: string): unknown;
  };
  return {
    clientId: caller.clientId,
    bindingId: binding.id,
    accountId,
    name: binding.name,
    scopes: binding.scopes,
    scope: {
      tenant: workspace,
      mongo: database.as(accountId),
      core: tenancy.core,
    } as unknown as Omit<WorkspaceScope, "member">,
  };
}
