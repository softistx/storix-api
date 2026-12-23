import type { BindingDoc } from "@/core/clients";

export const clientAppView = (binding: BindingDoc) => ({
  id: binding.id,
  clientId: binding.clientId,
  name: binding.name,
  scopes: [...binding.scopes],
  allowedOrigins: [...binding.allowedOrigins],
  status: binding.status,
  rootFolderId: binding.rootFolderId,
  version: binding.version,
  grantedBy: binding.grantedBy,
  grantedAt: binding.grantedAt,
  revokedBy: binding.revokedBy,
  revokedAt: binding.revokedAt,
  lastUsedAt: binding.lastUsedAt,
});
