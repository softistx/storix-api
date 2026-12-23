import { type Auditor, memberActor, toEvent } from "@/core/audit";
import type { BindingDoc } from "@/core/clients";
import type { TokenRecord } from "../tokens.rules";

interface Done {
  auditor: Auditor;
  workspaceId: string;
  principal: { accountId: string; name: string };
  ip: string | null | undefined;
}

// One event per admin write, recorded after it committed (`auditor.record`
// never throws). `meta` says what the client may do from now on.
export const recordClientApp = (
  done: Done,
  action: "client-app.create" | "client-app.update" | "client-app.revoke",
  binding: BindingDoc,
) =>
  done.auditor.record({
    ...toEvent({
      workspaceId: done.workspaceId,
      actor: memberActor(done.principal),
      ip: done.ip,
    }),
    action,
    target: { type: "CLIENT_APP", id: binding.id, name: binding.name },
    meta: {
      clientId: binding.clientId,
      status: binding.status,
      scopes: binding.scopes.join(" "),
    },
  });

// A scoped token minted or ended, under its app. Never the token or its hash.
export const recordToken = (
  done: Done,
  action: "access.mint" | "access.revoke",
  record: TokenRecord,
  folderName?: string,
) =>
  done.auditor.record({
    ...toEvent({
      workspaceId: done.workspaceId,
      actor: memberActor(done.principal),
      ip: done.ip,
    }),
    action,
    target: {
      type: "NODE",
      id: record.folderId,
      ...(folderName && { name: folderName }),
    },
    meta: {
      subject: record.subject,
      folder: record.folderId,
      mode: record.mode,
      origin: record.origin,
    },
  });
