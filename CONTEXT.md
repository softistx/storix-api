# Domain glossary

storix is the softistx file manager: a workspace's files in folders, shared with people, teams
and links, searchable, versioned, and embeddable in other softistx products through a widget.
The code, the GraphQL schema and the collections speak English, the default language of the
product (French is offered). Terms join this table slice by slice; the full model is
`docs/plan.md` §3.3.

| Term        | Meaning                                                                                                                                                              |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Module`    | A unit of the API declared by one `defineModule` manifest and listed in `src/modules/registry.ts`: its schema, resolvers, collections, permissions, codes.           |
| `Registry`  | The ONE list of modules (`src/modules/registry.ts`). Adding a module is one line there.                                                                              |
| `Kernel`    | `src/core/`: what every module may use. It depends on no business module. Business modules live in `src/modules/`.                                                   |
| `Workspace` | The tenant (`src/core/workspaces`). Registered in the core database, with its own database `storix_ws_<id>` (`MONGO_WORKSPACE_PREFIX`), named by the `x-storix-workspace` header (id or slug). Created `provisioning` with its first OWNER, then opened (`active`). |
| `Invitation` | An offer to join a workspace with a role, sent by e-mail (`src/core/invitations`, janus's invitation store in the core database). The code in the link is 43 characters of which only the sha256 is kept; it lives 7 days, and a workspace has one pending invitation per address. Its `role` is the `WorkspaceRole` enum. A refused code says why (`expired`, `already-accepted`, `revoked`) when it names a real invitation. The signed-in person whose verified address is the invited one accepts it, and becomes a `Member`. |
| `Member` | An account's place in a workspace (`src/core/members`, core database): a role, and `removedAt` once it left. Only a person is a member. |
| `Role` | `OWNER`, `ADMIN` or `MEMBER`. Permissions come from the modules' `defaultGrants`; OWNER holds all. Only an OWNER makes, demotes or removes an owner (`owners:manage`), and a workspace always keeps one. |
| `Team` | A named group of a workspace's members (`src/modules/teams`, the workspace's own database): `name`, unique in the workspace ignoring case, and `memberIds`, the ids of `Member` rows. Anyone reads teams (`teams:read`); OWNER and ADMIN change them (`teams:manage`). A member who leaves is taken out of every team. |
| `Grant` | A share of a node (`src/modules/shares`, the workspace's own database, a `grants` collection): `nodeId`, `principal` (`MEMBER` or `TEAM`, with the id of a `Member` row or a `Team`), `role` (`VIEWER` or `EDITOR`), `grantedBy`. One per node and principal. It reaches the node and everything under it. `shareNode`, `changeGrant` and `unshareNode` write it; a purge drops the grants of the nodes it deletes, and removing a member drops the grants they hold and the ones they made (before the removal commits, so a failing clean-up keeps the member), a rejoin drops any that still name the row, and deleting a team drops the grants made to it. |
| `Effective role` | The caller's role on a node (`roleOn`, `src/modules/shares`; `Node.myRole`): `OWNER` for the account that owns the tree, else the highest `Grant` on the node or a folder above it that names the caller's member or one of their teams (`EDITOR` above `VIEWER`); none is a 404, as for a missing node. VIEWER lists, previews, downloads and reads versions; EDITOR also uploads, renames, moves inside the tree, adds, restores and deletes versions, trashes and shares; only the OWNER restores, purges and empties the trash. Every node, version, trash and `/media` read goes through it. Not the workspace `Role` above. |
| `Node` | A folder or a file of the workspace's tree (`src/modules/nodes`, the workspace's own database, one `nodes` collection; in GraphQL `Node` is an interface, `Folder` and `File` implement it): `name`, `parentId` (null for a root), `ancestors` (ids from the root down to the parent), `ownerId`, `treeRev`, `version`. Names are unique among siblings ignoring case; depth is at most 16. A file also holds `key`, `mimeType`, `size` (the storage's, never the caller's), `family`, `tags`, `meta`, `status`, `cropsStatus` (the status of its crops: the file's own `status` unless a focal-point move has them redone, then `PROCESSING`, or `FAILED` when only that redo failed; the file stays `READY`) and `focalPoint`. |
| `Rendition` | A derived image of a file, written by the worker (`src/worker.ts`, `src/modules/files/services/renditions.service.ts`, `src/modules/files/rules/renditions*.rules.ts`) at `workspaces/<workspaceId>/files/<key>/<size>`: `thumb` (320 px) and `preview` (1600 px) WebP, from a JPEG, PNG, WebP or PDF (page 1); a picture also has four JPEG crops (`square` 1:1, `portrait` 4:5, `story` 9:16, `landscape` 16:9, the common social media presets) around its `focalPoint`, stored per focal point: the crops of the centre sit under the blob's own key, those of any other point under a key derived from the blob and the point rounded to a thousandth (`cropsKeyOf`, listed in `blobs.crops`, exposed as `File.cropsKey`), so copies of one blob at different points keep their own crops and copies at the same point share them. The `renditions` queue (`src/queues`) holds one job per file, enqueued by `addFile` after its commit, and a `crops` job per `setFocalPoint` (carrying its focal point; the crops redone from the stored original; a crop's `ETag` is the stored object's, so it changes with its pixels). `File.renditions` lists the sizes of a `READY` file. A file with renditions to make is `PROCESSING`; it becomes `READY`, or `FAILED` when only the previews failed (the original stays downloadable). |
| `Blob` | The record that an uploaded object was taken as a file (`src/modules/files`, a `blobs` collection): `key` (unique), `size`, `mimeType`, `refs` (holders: each node holds one, each version row holds one; a copy shares the blob and raises it, a restore holds the same blob again without storing an object). `addFile` writes it with the file's node in one transaction; a key already recorded, of another workspace or kind, malformed or never uploaded is `files.errors.key-unknown`. A `files` object is readable at `/media` only while a live (not trashed) node holds its key that the caller owns or reads through a grant (viewer at least). Once `refs` is 0 the orphan sweep removes the blob, its object and its sizes. |
| `Orphan sweep` | The `sweep` job (`bun run storage:sweep`, `sweepAll`): removes blobs with `refs` 0 released over 24 hours ago (and held by no node or version) and objects no blob records that were last written over 75 minutes ago, with their sizes. A recorded object is never removed; usage is untouched. A removed orphan's claim (a `refs` 0 blob, released at claim time) stays until the grace window has passed, so a late `addFile` of it is refused. Safety brakes (a dry pass before any claim: many unrecorded keys against few recorded blobs, a future `lastModified`, a mass of released blobs) stop a workspace: the report says `braked`, the script exits 2 (no override); a hit cap says `capped` and exits 0. One run per workspace at a time (a `sweepLocks` lease, 30 minutes, renewed between steps); a held workspace is skipped, not failed. |
| `Star` | A member's favourite (`src/modules/files`, a `stars` collection): `accountId`, `nodeId`; one per pair. `setStarred` makes or removes it; `starred` lists the latest first; `Node.starred` tells, for the caller, whether a node is starred (one `stars` read per request, a per-request loader). Only the member's own live nodes are listed: a trashed node (or, once sharing exists, one no longer readable) is skipped when read, and its star stays, so a restore brings it back. |
| `Version` | One state of a file (`src/modules/files`, a `versions` collection): `fileId`, `number` (gap-free, from 1, unique per file, never reused), `blobKey`, `size`, `mimeType`, `createdBy`, `note`, `restoredFrom`. The node's `currentVersionId` names the current one, which is never deleted. `addFile` with `NEW_VERSION` and `addFileVersion` append one; `restoreFileVersion` appends one that holds an older blob (no object stored); `deleteFileVersion` removes a non-current one. A file made before versions (or copied) gets its version 1 on first use. Retention (`bun run retention`) drops versions past the workspace's `versionsMax` (20) or older than its `versionsDays` (90), never the current one. A version's key is readable at `/media` while its file is a live node the caller can read. |
| `Recent` | A file a member uploaded or opened (`recents` collection): `accountId`, `nodeId`, `at`; one per pair, a repeat moves it up, 200 kept per member (the oldest are removed when one is noted). `addFile` and `openFile` note it; `recentFiles` lists files only, the latest first, as a `RecentPage` of `RecentEntry { node, openedAt }` (`at` of the row). |
| `Quota` | A workspace's storage ceiling, `quotaBytes` on its core `workspaces` document (10 GiB by default, set by `bun run workspace:quota`). The `files` `PUT` refuses a declared length that does not fit (413 `quotas.errors.exceeded`) before reading the body; `addFile` refuses atomically. |
| `Usage` | The counters of a workspace (`workspaces.usage`): `bytes` (each blob once, shared blobs included once), `files`, `versionBytes` (blobs held only by versions, no node), `trashBytes` (blobs held only by trashed nodes); a blob is in exactly one state (live, trash, versions) and `bytes` is their sum. `files` counts live file nodes (a trashed file is not one). Moved in the transaction of every write that changes who holds a blob (`accounted`: add, version, trash, restore, purge); `bun run quota:reconcile` recounts and fixes drift. The `storage` query shows them, with `Storage.largestFiles(first)`: the biggest live files the caller can read (at most 50, trashed files and folders left out), by size descending, read through the `nodes_largest` index. |
| `Trash` | A node with `trashedAt` set (`src/modules/trash`). Trashing stamps the top node (`trashedAt`, `trashedBy`, `trashRootId` null: the trash's entry) and everything live under it (same stamp, `trashRootId` = the top), so the subtree leaves every list and read (`nodes`, `node`, `/media`, versions are 404) and a restore brings back that subtree only. `trash` lists the caller's entries, newest first. `restoreNodes` returns a node to its folder, or to the owner's root when that folder is gone or trashed, and a name a live sibling holds becomes `name (1)` (a restore never fails on a name). `purgeNodes` and `emptyTrash` delete the nodes with their versions, stars and recents, release one blob hold per node and per version row and free the quota. A purge or retention is per entry, in its own transaction. Needs `nodes:manage`; the tree is private to its owner until sharing. |
| `Settings` | A workspace's tunables (`workspaces.settings`): `trashDays` (30), `versionsMax` (20), `versionsDays` (90). Read with `Workspace.settings`, changed by `updateWorkspaceSettings` (`workspace:manage`: OWNER and ADMIN), audited as `workspace.settings`. |
| `Retention` | `bun run retention` (`src/scripts/retention.ts`): per active workspace, purges trash entries older than `trashDays`, then drops versions past `versionsMax` or older than `versionsDays`. Schedule it hourly from the host; the sweep removes the released blobs. It exits 1 when a workspace, a trash entry or a file's versions failed. |
| `Root` | A member's private top folder, "My files": made when they join (`nodesOnJoin`), or on first use. Nobody else sees it until sharing exists; a root is never renamed or moved. |
| `Transfer` | What `removeMember(transferTo:)` does with a leaver's files: their whole tree, trashed nodes included, moves under the receiver's root as a folder `Files of <name>`, and the receiver owns it. It runs before the removal commits, so a failed transfer fails the call and nobody is removed. |
| `Shared lists` | `sharedWithMe` lists the nodes shared with the caller by a grant to them or to one of their teams, `sharedByMe` the live nodes that carry a grant the caller made (`grantedBy`; an editor's re-share is theirs, not the owner's) and that the caller can still read (their own, or under a grant they hold, so a revoked editor no longer lists it); both are `NodePage`s (folders first, then by name, cursor paged) and list only the topmost shared node, never one under a shared ancestor. Trashed nodes are left out, and a transfer keeps every blob (only Mongo changes, no S3 object, key or version is touched). There is no public-link module, so no link ends with a removal. |
| `Notification` | One entry of an account's inbox (`src/modules/notifications`, the core database, a `notifications` collection, per account across workspaces): `kind` (`SHARED`, `ROLE_CHANGED`, `QUOTA_THRESHOLD`), the actor, the node and role or the percent, and `readAt`. Made by the `Notify` port (`src/core/notify`) that shares and files call; never for the actor themself, one per recipient (a team grant gives one per member except the node's owner, de-duplicated). An account that leaves a workspace loses that workspace's entries. `notifications`, `unreadNotificationCount`, `markNotificationRead` and `markAllNotificationsRead` read and clear it. |
| `Mail preference` | An account's `mails` switch (`mailPreferences`, on by default; `mailPreferences` and `setMailPreferences`). Off, the notification is still recorded but no mail is sent. |
| `Quota alert` | A notification and mail to a workspace's owners and admins, the uploader included (it is a workspace-level alert, not a message about what the actor did), when a change takes its usage to 85 % or 95 % of the quota (a write past 100 % is refused, not alerted), once per crossing (`quotaMarks` holds the level reached, re-armed when usage is seen under it). Every path that moves the stored bytes asks for it: upload, new version, restore or delete of a version, copy, trash, restore, purge and empty trash. The usage is read after the write commits, so in a rare race two writes may each see the level the other crossed and an alert may fire just below a level; the next write re-arms it. |
| `Rename (workspace)` | `renameWorkspace(name)` changes the workspace's display name only (OWNER and ADMIN, audited as `workspace.rename`); the slug and the id never change. |
| `AuditEvent` | One append-only record of a write in a workspace (`src/core/audit`, the workspace's own database): `at`, `actor`, `action` (`team.create`, `member.remove`, …), `target`, `ipHash` (a keyed HMAC of the client address, never the address) and `meta` (never a secret). Recorded through the `Auditor` port (`ctx.audit.record`) after the write committed; a failure to record is logged and never undoes the write. OWNER and ADMIN read it (`audit:read`). |
| `Principal` | Who a request is from, as the `Identity` port (`src/core/identity`) gives it. The rest of the API stores an `accountId` as an opaque string and never imports janus. |
| `Identity` | The port (`src/core/identity`) behind which accounts live. The identity provider authenticates; janus is the directory and the invitation store, and is imported nowhere else (`bun run deps:check`). |
| `Viewer` | The `Principal` of the request as the GraphQL type `Viewer` (null for a guest, that is a request with no credential). |
| `Step-up` | A fresh proof of identity for sensitive operations: a sign-in at the provider less than 10 minutes old (the token's `auth_time`). |

## Error codes

A refusal carries a code `<module>.errors.<slug>`, declared per module with `defineCodes` and
declared by each module's `<name>.errors.ts` and gathered in `ErrorCode` (`src/i18n/codes.ts`). Its message is data: one row per code and language
in the `translations` collection, written by a data migration, served by `Query.errorCatalogue`.
`bun run context:check` fails when a declared code has no row here, and `src/i18n/coverage.spec.ts`
when a code lacks a message in English or French.

| Code | Meaning |
| ---- | ------- |
| `auth.errors.unauthenticated` | No credential where one is needed, or a credential that is refused (401). |
| `auth.errors.forbidden` | Signed in, but not allowed to do this (403). |
| `auth.errors.client-header-required` | A `/graphql` request lacks the `x-storix-client` header (403, cross-site request protection). |
| `auth.errors.step-up-required` | The operation needs a recent re-authentication. |
| `auth.errors.second-factor-required` | The sign-in needs the account's second factor. |
| `auth.errors.rate-limited` | Too many attempts; `params.minutes` says when to retry (`extensions.retryAfter`, in seconds). It also answers a second-factor code past janus's per-account limit (`reason: throttled`), 429. |
| `auth.errors.api-key-not-accepted` | An API key reached a path or an account operation it may not (401). |
| `identity.errors.invalid-credentials` | A sign-in failed: a wrong password, an unknown address or a deactivated account, which are never told apart (401). |
| `identity.errors.email-unverified` | The operation needs a verified e-mail address (403). |
| `identity.errors.token-invalid` | A link or challenge token is unknown, spent, expired or stale (400). |
| `identity.errors.second-factor-invalid` | A second-factor or step-up code is wrong or already used; `extensions.attemptsLeft` says how many tries remain (400). |
| `identity.errors.second-factor-state` | The second factor is not in the state the operation needs: not enrolled, or already active (409). |
| `identity.errors.current-password-wrong` | The current password of `changePassword` is wrong; nothing changed (400). |
| `identity.errors.session-not-found` | `revokeSession` named no standing session of the caller's account: another account's, unknown or ended, never told apart (404). |
| `identity.errors.account-conflict` | The signed-in address belongs to an account linked to another user of the provider; an operator decides ([docs/deployment.md](docs/deployment.md)) (403). |
| `identity.errors.scope-missing` | The access token lacks the API's scope (403). |
| `identity.errors.unavailable` | The identity store cannot answer; try again (503). |
| `workspaces.errors.not-found` | The workspace does not exist, is not open yet, or the caller is not a member: the three are never told apart (404). |
| `workspaces.errors.workspace-required` | A workspace operation came without the `x-storix-workspace` header (400). |
| `workspaces.errors.slug-taken` | A workspace with this slug exists (409, field `slug`). |
| `workspaces.errors.last-owner` | The change (a demotion, a removal, leaving) would leave the workspace without an owner (409). |
| `members.errors.not-found` | No active member with this id in the workspace (404). |
| `invitations.errors.not-found` | No invitation with this id in the workspace, or the caller may not see it (404). |
| `invitations.errors.invalid` | An invitation code names no invitation (unknown, malformed or replaced by a resend), or one of a workspace that is not open (400). |
| `invitations.errors.expired` | The invitation's 7 days have passed (400). |
| `invitations.errors.already-accepted` | The invitation was already accepted (400). |
| `invitations.errors.revoked` | The invitation was withdrawn by an admin (400). |
| `invitations.errors.not-pending` | The invitation was accepted or revoked, so it cannot be sent again or revoked (409). |
| `invitations.errors.limit` | The workspace already has 200 pending invitations (409). |
| `invitations.errors.already-member` | The address already belongs to a member of the workspace (409, field `email`). |
| `invitations.errors.password-required` | The invitee has no account yet and gave no password (400, field `password`). |
| `invitations.errors.wrong-address` | The signed-in address is not the invited one (403). |
| `teams.errors.not-found` | No team with this id in the request's workspace; a team of another workspace is the same answer (404). |
| `teams.errors.name-taken` | Another team of the workspace has this name, in any case (409, field `name`). |
| `teams.errors.member-unknown` | An id given to `setTeamMembers` is not a current member of the workspace: malformed, unknown, of another workspace or of a member who left (400, field `memberIds`). |
| `shares.errors.not-found` | No node the caller can read with this id, or no grant with this id on it; an unknown id, another workspace's node, a stranger's and a trashed node are one answer (404). |
| `shares.errors.principal-unknown` | The member or team given to `shareNode` is not a current one of the workspace: malformed, unknown, of another workspace or of a member who left, or of the node's own owner, who holds OWNER already (400, field `principal`). |
| `shares.errors.already-shared` | The node already has a grant for this member or team; change it with `changeGrant` (409, field `principal`). |
| `shares.errors.owner-only` | The caller reads the node but is only a viewer: sharing is for its owner and its editors (403). |
| `notifications.errors.not-found` | No notification of the caller with this id: unknown, malformed, or another account's (404). |
| `nodes.errors.not-found` | No node with this id in the caller's tree: unknown, malformed, of another workspace or another member's are never told apart (404). |
| `nodes.errors.name-taken` | A sibling of the folder already has this name, in any case (409, field `name`). |
| `nodes.errors.too-deep` | The folder would sit deeper than 16 levels, root included (409). |
| `nodes.errors.cycle` | A folder was moved into itself or into its own subtree (409). |
| `nodes.errors.conflict` | The node changed since the `version` the caller sent: a rename or a move came first (409). |
| `nodes.errors.not-a-folder` | The parent or destination is not a folder (400, field `parentId`). |
| `nodes.errors.move-too-large` | The moved folder holds more than 5,000 nodes (409). `trashNodes` and `restoreNodes` refuse the same size, so what is trashed can be restored. |
| `nodes.errors.root-locked` | A root was renamed or moved (409). |
| `files.errors.key-unknown` | `addFile` named a key that is not a recordable upload: another workspace's or kind's, malformed, never uploaded, empty, or already recorded (400, field `key`). |
| `files.errors.not-a-file` | `updateFile` or `setFocalPoint` named a folder: only a file has tags, metadata and a focal point (400, field `id`). |
| `files.errors.copy-too-large` | The copied folder, with what it holds, has more than 5,000 nodes (409). |
| `files.errors.not-renderable` | `setFocalPoint` named a file that is not a JPEG, PNG or WebP picture: only these have crops (400, field `id`). |
| `versions.errors.not-found` | A version operation named a version that does not exist on that file (404, field `versionId`). |
| `trash.errors.not-trashed` | `restoreNodes` or `purgeNodes` named a node that is not in the trash (409). A node that went to the trash with a folder is `nodes.errors.not-found`: restore or purge the folder. |
| `versions.errors.is-current` | `restoreFileVersion` or `deleteFileVersion` named the current version (409, field `versionId`). |
| `files.errors.invalid-focal` | `setFocalPoint` got a coordinate that is not a number from 0 to 1 (400, field `focalPoint`). |
| `quotas.errors.exceeded` | The file does not fit in what the workspace has left of its quota (413). The `/media` PUT answers it from the declared length before reading the body (nothing is stored); `addFile` answers it when the recorded size does not fit (the object is deleted). |
| `storage.errors.too-large` | An upload is larger than its kind allows (413); `params.limitMib` is the limit. |
| `storage.errors.unsupported-type` | The content type is not one the kind accepts (`avatars`: JPEG, PNG, WebP), or the first bytes are not the declared type's (415). |
| `storage.errors.empty` | The upload has no bytes (400). |
| `storage.errors.rate-limited` | Too many uploads for this account in this workspace (429); `params.seconds` and `extensions.retryAfter` say when to retry, and the `Retry-After` header too. |
| `storage.errors.unavailable` | The object store did not answer, or is not configured (503). |
| `storage.errors.unprocessable` | A picture could not be decoded or made into its sizes (422). |
| `storage.errors.stalled` | The client sent nothing for 60 seconds during an upload (408). |
| `storage.errors.not-found` | No such file in the request's workspace; a key of another workspace and a refused reader are the same answer (404). |
| `storage.errors.range-not-satisfiable` | The `Range` starts past the end of the file (416). |
| `storage.errors.interrupted` | The body ended short of its `Content-Length`, or ran past it (400). |
| `validation.errors.invalid-input` | An input was refused as a whole; `extensions.fields` lists each field (400). |
| `validation.errors.invalid` | A field's value is not valid. |
| `validation.errors.out-of-range` | A number is outside its bounds. |
| `validation.errors.invalid-cursor` | A page cursor is malformed or stale. |
| `validation.errors.invalid-filter` | A list filter is not valid. |
| `validation.errors.too-short` / `too-long` | A string is shorter or longer than its limit. |
| `validation.errors.too-few` / `too-many` | A list has fewer or more items than its limit. |
| `validation.errors.invalid-format` | A string does not match its format or pattern. |

## Deploy

`deploy/` is the staging stack: one API image runs the api, the worker, the `jobs` scheduler (sweep, retention, quota reconcile) and the `migrate` one-shot (`db:sync` then `db:migrate`) that `deploy.ts` runs before the roll. Run it as `bun deploy/deploy.ts`: it takes the host's shared deploy lock itself. Runbook: `docs/deployment.md`.
