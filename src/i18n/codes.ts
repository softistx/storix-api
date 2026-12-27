// Every code the API answers with, in module order: the inventory. Each module
// declares its own codes in its `<module>.errors.ts`; this file only gathers
// them. tsc refuses a code that is not in it (`fail`, `FieldIssue`), the
// coverage spec requires a message for each in every shipped language and a row
// in CONTEXT.md, and that every registered module's `codes` are in it. A slice
// that adds a module with codes adds its `codes` here, beside the manifest's.
import { clientApps } from "@/core/clients/clients.errors";
import { scopedTokens } from "@/core/clients/tokens.errors";
import { identity } from "@/core/identity/identity.errors";
import { invitations } from "@/core/invitations/invitations.errors";
import { members } from "@/core/members/members.errors";
import { platform } from "@/core/platform/platform.errors";
import { storage } from "@/core/storage/storage.errors";
import { auth, validation } from "@/core/system/system.errors";
import { ai } from "@/core/workspaces/ai.errors";
import { workspaces } from "@/core/workspaces/workspaces.errors";
import { files, versions } from "@/modules/files/files.errors";
import { links } from "@/modules/links/links.errors";
import { nodes } from "@/modules/nodes/nodes.errors";
import { notifications } from "@/modules/notifications/notifications.errors";
import { publicSurface } from "@/modules/public-surface/public-surface.errors";
import { quotas } from "@/modules/quotas/quotas.errors";
import { search } from "@/modules/search/search.errors";
import { shares } from "@/modules/shares/shares.errors";
import { teams } from "@/modules/teams/teams.errors";
import { trash } from "@/modules/trash/trash.errors";

export const errorCodes = [
  ...auth,
  ...validation,
  ...identity,
  ...workspaces,
  ...ai,
  ...platform,
  ...members,
  ...invitations,
  ...shares,
  ...links,
  ...notifications,
  ...teams,
  ...nodes,
  ...files,
  ...versions,
  ...trash,
  ...quotas,
  ...storage,
  ...search,
  ...clientApps,
  ...scopedTokens,
  ...publicSurface,
] as const;

export type ErrorCode = (typeof errorCodes)[number];
