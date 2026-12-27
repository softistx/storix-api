# Troubleshooting

Each heading is the exact message. The boot rule behind them is in [development.md](development.md#boot-and-deploy).

## `N migration(s) pending: run bun run db:migrate`

The server stops at startup with `MigrationsOutOfSyncError`.

**When:** in production (outside production the server migrates itself), when the build lists migrations the database has not applied, usually because the new version was rolled out before the data step.

**Why:** the new code reads texts and indexes those migrations write, and every instance racing to migrate at boot is unsafe, so production refuses.

**Fix:** run the data step, then start the server again.

```sh
bun run db:migrate --status   # the pending ids
bun run db:migrate
```

## `Migration "2026-12-23-clavix-links-backfill" is recorded as applied and is no longer in the list. Put it back, or remove its record by hand.`

`db:migrate` stops with `MigrationError`.

**When:** on a database that ran a build of the integration branch in which the backfill had that id.

**Why:** the backfill is now `2026-12-26-clavix-links-backfill`, and `db:migrate` refuses a recorded migration its build does not list.

**Fix:** remove the old record by hand from the core database (`MONGO_CORE_DATABASE`), then run `db:migrate` again. The new backfill only inserts missing links, so running it after the old one is safe.

```js
db.nxgt_migrations.deleteOne({ _id: "2026-12-23-clavix-links-backfill" });
```

## `N migration(s) recorded but not in this build: <ids>`

A warning on the console. The server does start.

**When:** the database has migrations a newer build ran, and this build does not list them: an old instance restarting during a rollout, or a code rollback after `db:migrate`.

**Why:** the server must come up in both cases, so it only warns. The newer texts stay in the database, and this build serves the codes it knows.

**Fix:** none for a rollout in progress. After a code rollback, undo the newer migrations with the **newer** build, or deploy it again: the old build's `db:migrate` refuses a migration it does not list. See [Rollback](deployment.md#rollback).

```sh
bun run db:migrate --status
bun run db:migrate --rollback-to <last id the old build lists>   # from the newer build
```

## `--rollback-to needs an id`

`bun run db:migrate --rollback-to` was given no id.

**Fix:** pass the id of the migration to keep; everything after it is undone. `--status` lists the ids.

```sh
bun run db:migrate --status
bun run db:migrate --rollback-to 2026-11-13-auth-validation-errors
```

A rollback goes to the list that holds the id: an id of the core list undoes only core migrations and leaves the workspace migrations untouched (and the reverse). Preview it first with `--rollback-to <id> --dry-run`. The workspaces print one line each, then the core states print as a table (`console.table`) after those lines, one row per migration (`id`, `state`, `appliedAt`). Any argument other than `--dry-run`, `--status` and `--rollback-to <id>` (or `--rollback-to=<id>`) is refused, so a mistyped flag never runs an apply.

## `translations: no fallback-language text for <code> (en), ...`

The server stops at startup while it loads the translations.

**When:** a declared error code has no row in the fallback language (English) in the `translations` collection: its migration was not applied, or a row was deleted by hand.

**Why:** English is the last step of every language's chain; without it a client could receive a code with no message.

**Fix:** apply the migration that writes the code's texts, or add the English text to that migration and run it.

```sh
bun run db:migrate
```

## `no translations in the fallback language "en"`

The server stops at startup while it loads the translations.

**When:** the `translations` collection holds no row at all in English: the migrations were never applied to this database (a new or emptied one), or the collection was dropped.

**Why:** English is the last step of every language's chain, so with no English rows no refusal can be worded.

**Fix:** apply the migrations.

```sh
bun run db:migrate
```

## `TOTP_KEYS: ...`

The server stops at startup while it reads the environment.

**When:** `TOTP_KEYS` is set (it is optional) and an entry has no `id:` (`id:key`), two entries share an id, a key is not 32 random bytes in base64, or the development key is used in production.

**Fix:** generate a key and list it as `id:key`; the first entry seals, every entry opens.

```sh
echo "TOTP_KEYS=k1:$(openssl rand -base64 32)"
```

## `MAIL_URL`, `UI_ORIGIN` or `MAIL_FROM` is invalid

The server stops at startup while it reads the environment.

**When:** `MAIL_URL` is not `smtp://` or `smtps://`, `UI_ORIGIN` is not an origin (`https://app.example.com`, no path), or `MAIL_FROM` is not a plain e-mail address.

**Fix:** correct the variable. With no `MAIL_TRANSPORT` and `MAIL_URL` unset outside production, the mails are printed to the console instead (tokens print as `<hidden>` outside `NODE_ENV=development`).

## `backup-alert: could not mail <address>`

**When:** in `docker logs` of the backup container, or from `backup-alert` run by hand: the alert of a failed or stale backup did not leave.

**Why and fix:** the end of the line says why.
- `bumail not reached`: the container is not on `bumail-internal`, `BUMAIL_URL` is wrong or bumail is down.
- `HTTP 401 UNAUTHENTICATED`, `FORBIDDEN`, `SEND_SCOPE_REQUIRED`: the key is wrong, revoked or lacks `mail:send`. Rotate it ([deployment.md](deployment.md#mail)) and redeploy.
- `SEND_DOMAIN_UNVERIFIED`, `SEND_DKIM_MISSING`, `SEND_DOMAIN_FORBIDDEN`: `MAIL_FROM` is not on a verified domain the key may use.
- `SEND_RECIPIENTS_SUPPRESSED`: the address bounced; remove it from the suppression list in the bumail console.
- `the bumail key file (BUMAIL_API_KEY_FILE) is missing or empty`: `MAIL_API_KEY_FILE` is unset or empty; fill it and redeploy with `--backup`.

## `Invalid CLAVIX_* environment:`

The server stops at startup with `ClavixEnvError`, naming each refused variable.

**When:** in production one of the seven `CLAVIX_*` variables is missing; elsewhere only some are set; a URL is not `https` in production; a `*_FILE` path is missing or unreadable. An empty webhook secret file counts as unset.

**Fix:** set all seven (`.env.example`), or, outside production, none.

## Every signed request is 503 `identity.errors.unavailable`

**When:** the `CLAVIX_*` settings are absent, or the provider, its key set or the Redis that remembers DPoP proofs does not answer.

**Fix:** set the settings; check the provider and `REDIS_URL`. The cause is logged as `identity provider unavailable`.

## `auth.errors.unauthenticated` (401) with a token

**When:** the token is expired, not bound with DPoP, for another audience or scope, or a machine token; the proof is missing, reused or made for another method or URL; the user is disabled at the provider; or the account cannot be matched (an unverified address) or is inactive.

**Why:** a credential that is refused is never treated as a guest.

**Fix:** sign in again, send a new proof with each request, and check that `CLAVIX_API_ORIGIN` is the public origin clients call.

## `client-apps.errors.not-bound` (403) from a machine client

**When:** no live binding joins the token's client id and the workspace of `x-storix-workspace`: never bound, disabled, revoked, the header missing or naming no workspace. The answer is the same for all, on purpose.

**Fix:** as an OWNER or ADMIN of the workspace, list `clientApps`: bind the client id (`createClientApp`) or enable it again (`updateClientApp(enabled: true)`). A revoked binding stays revoked: bind the client again.

## `client-apps.errors.forbidden` (403) from a machine client

**When:** the operation selects a field or calls a route that is closed to clients, or the binding lacks the scope (`params.field` names the field).

**Fix:** drop the field from the document (`owner`, `grants`, `starred`, the viewer and everything about people are never open), or add the scope with `updateClientApp`. The list is `src/core/clients/allow-list.ts`.

## A machine token is `auth.errors.unauthenticated` (401)

**When:** the token is not DPoP-bound, lacks the `storix:integration` scope, is for another audience, or the proof does not match the method and URL.

**Fix:** require DPoP on the client at the provider, ask for that scope and `CLAVIX_AUDIENCE`, and build the proof for the URL under `CLAVIX_API_ORIGIN`.

## Identity operations fail with a missing index or validator

**When:** the identity collections (users, sessions, tokens, relations, invitations) were never synced. Outside production the server syncs them at boot; in production only with `MONGO_AUTO_SYNC`.

**Fix:** run the schema step of the deploy.

```sh
bun run db:sync
```

## Second factors no longer open after a rollback (a lost `TOTP_KEYS` key)

After a rollback to the embedded sign-in, a user who enrolled an authenticator cannot confirm a code.

**Why:** the secrets are sealed with a key of `TOTP_KEYS`; every key that ever sealed one must stay listed to open it.

**Fix:** restore the key. When it is truly lost, the affected accounts must have their second factor reset by an operator (clear it in the `users` collection) and enrol again.

## `auth.errors.rate-limited` (429) on workspace creation or invitations

**When:** a client address went past `RATE_LIMIT_WORKSPACE_CREATE` or `RATE_LIMIT_INVITATION_CODE` (a code previewed or accepted), or an inviter past `RATE_LIMIT_INVITATION_SEND` (`<attempts>/<seconds>`). `extensions.retryAfter` says how long to wait.

**Why:** behind a proxy every visitor looks like one address unless the forwarded address is honoured (`API_PROXY_SECRET`, `src/http/client-ip.ts`).

**Fix:** wait, or raise the variable. The limit is off when `REDIS_URL` is unset.

## `invitations.errors.invalid`, `expired`, `already-accepted`, `revoked` (400) on a link that looked fine

**When:** `invitationPreview` or `acceptInvitation` got a code that cannot be used.

**Why:** `expired`: the 7 days passed. `already-accepted`: the code was used. `revoked`: an admin withdrew the invitation. `invalid`: the code names no invitation at all (a typo, a truncated link, or a code replaced by `resendInvitation`, whose new code retired the old one) or its workspace is not open.

**Fix:** an admin sends the invitation again (`resendInvitation`: a new code, the old one dies) or issues a new one; for `already-accepted` the person is already a member. A mail scanner that follows links does not spend a code: the link opens a page that posts it from a button.

## `invitations.errors.not-pending`, `limit`, `already-member` (409)

**When:** `revokeInvitation` or `resendInvitation` on an invitation that is no longer pending (`not-pending`); `issueInvitation` with 200 pending invitations in the workspace (`limit`) or to an address that is already a member (`already-member`, field `email`).

**Fix:** `not-pending`: list the invitations and act on a pending one, or issue a new one. `limit`: revoke stale invitations. `already-member`: change the member's role instead.

## `invitations.errors.wrong-address`, `identity.errors.email-unverified` (403) on `acceptInvitation`

**When:** the signed-in person's address is not the invited one, or is not verified at the provider.

**Fix:** sign in with the invited address, after verifying it at the provider.

## `invitations.errors.not-found` (404)

**When:** an invitation operation named a scope that is not the workspace of the `x-storix-workspace` header, or an invitation id outside it.

**Fix:** send the header of the workspace that owns the invitation, and pass that workspace's id as `scope`.

## `auth.errors.client-header-required` (403)

**When:** a `/graphql` request came without an `x-storix-client` header, or with an empty one. The refusal comes before the query is parsed, so it hits every operation, signed in or not.

**Why:** a browser sends a custom header only after a CORS preflight, which a page of another origin does not pass; the check keeps cross-site requests from reaching a resolver, cookie or not.

**Fix:** send the header with any non-empty value, the client's name.

```sh
curl -s localhost:3000/graphql -H 'content-type: application/json' -H 'x-storix-client: my-app' \
  -d '{"query":"{ viewer { id } }"}'
```

## `members.errors.not-found` (404)

**When:** `changeMemberRole` or `removeMember` named a `memberId` that is not a current member of the request's workspace: malformed, unknown, a member of another workspace, or one who already left.

**Why:** the answer is the same for all four so that an id from another workspace tells nothing.

**Fix:** send the `x-storix-workspace` header of the workspace that owns the member, and an id from its `members` list (`nodes { id }`, not the `accountId`).

## `workspaces.errors.workspace-required` (400) on a workspace operation

**When:** a members or workspace query came without the `x-storix-workspace` header.

**Fix:** send the header with the workspace id or slug. Refusals come in this order: 401 (not signed in), 400 (no header), 404 (`workspaces.errors.not-found`), 403 (missing permission).

## `workspaces.errors.not-found` (404) for a workspace that exists

**When:** the workspace is unknown, still `provisioning`, or the caller is not a member of it. All three answer alike so that a stranger learns nothing.

**Fix:** check the id or slug and the membership. A workspace left in `provisioning` by a crash is opened by the hourly `provisioning-finish` job once it is an hour old (`bun run provisioning:finish`); if it stays, read the job's log.

## `workspaces.errors.slug-taken` (409) on `createWorkspace`

**When:** another workspace, even one still provisioning, holds the slug.

**Fix:** choose another slug.

## `workspaces.errors.last-owner` (409) on a role change, removal or leave

**When:** the operation would leave the workspace with no OWNER.

**Fix:** promote another member to OWNER first, then demote, remove or leave.

## `workspaces.errors.suspended` (403) on a write

**When:** a mutation, an upload on `/media`, a visitor's drop on a share link or a client token's write, in a workspace whose `suspendedAt` is set.

**Why:** the platform's operators suspended the workspace. It is read-only for everyone; nothing is deleted, and the retention and sweep jobs skip it.

**Fix:** reads keep working. An operator restores it with `restoreWorkspace`.

## `platform.errors.not-found` (404) on every console operation

**When:** the signed-in person is not an operator, or `CLAVIX_*` is not set (then nobody is).

**Why:** the console answers as if it did not exist.

**Fix:** name the first operator with `bun run operators:grant --email <address>` (the account must exist and have a verified address). After that, an owner invites the others.

## `platform.errors.forbidden` (403)

**When:** the operator's role does not grant the operation: `viewer` reads, `admin` also manages workspaces, `owner` also manages operators and invitations.

**Fix:** ask an owner to change the role.

## `auth.errors.step-up-required` (403) on a role change, a member removal or an invitation

`changeMemberRole`, `removeMember`, `issueInvitation` and `revokeInvitation` answer 403 with this code.

**When:** the sign-in at the provider (the token's `auth_time`) is older than 10 minutes, or the token has no `auth_time`. `leaveWorkspace` never asks for it.

**Why:** these operations are sensitive, so they need a recent proof, after the permission check (a caller who may not manage members gets `auth.errors.forbidden` instead).

**Fix:** send the person to sign in again at the provider (`prompt=login` or `max_age`), then retry with the new token.

## `auth.errors.forbidden` (403)

Any operation can answer 403 with this code.

**When:** the signed-in member lacks the permission the operation needs (for example a MEMBER calling `auditEvents`, which needs `audit:read`, or managing members).

**Why:** the permission check runs before the operation, and the role's grants (OWNER holds all, ADMIN has `defaultGrants`) do not include it.

**Fix:** ask an OWNER or an ADMIN with the permission to do it, or to change your role. Retrying the same call does not help.

## `teams.errors.name-taken` (409) and `member-unknown` (400)

**When:** `createTeam`, `renameTeam` or `updateTeam` with a name another team of the workspace already has (`name-taken`, field `name`); `setTeamMembers` or `updateTeam` with an id that is not a current member of the request's workspace (`member-unknown`, field `memberIds`).

**Why:** names are compared ignoring case (`Design` and `design` are one). Member ids are `Member.id`s (not account ids), and a member who left, a member of another workspace or a malformed id is unknown.

**Fix:** pick another name, or list `teams` to find the existing one. For `member-unknown`, take the ids from `members` of the same workspace (the `x-storix-workspace` header) and send the list again; the team was not changed.

## `teams.errors.not-found` (404)

**When:** a team operation named an id that is malformed, was deleted, or belongs to a team of another workspace.

**Fix:** send the `x-storix-workspace` header of the workspace that owns the team, and an id from its `teams`.

## `storage.errors.*` on `/media`

**When:** `PUT /media/<kind>` or `GET /media/<kind>/<key>` is refused. The body is `/graphql`'s shape, `{ "errors": [{ "message", "extensions": { "code", "params" } }] }`, with the refusal's status.

**Why and fix, by code:**
- `not-found` (404; a `files` object is also 404 until `addFile` records its key, and for any member but its owner): the key is not in the workspace named by `x-storix-workspace`. A key of another workspace, an unknown one and a caller who may not read are the same answer. Send the header of the workspace that stored the file.
- `too-large` (413, `params.limitMib`): the `Content-Length` is over the kind's limit (`files` 95 MiB, `avatars` 10 MiB, `logos` 1 MiB); nothing was read or stored.
- `unsupported-type` (415): `avatars` and `logos` take JPEG, PNG and WebP only, and the first bytes must match the declared `Content-Type`. `files` takes any type.
- `empty` (400): a zero-length body. `interrupted` (400): the body ended short of, or ran past, its `Content-Length`; send it again.
- `rate-limited` (429): 30 uploads a minute per account and workspace (burst 60). Wait `params.seconds` (also the `Retry-After` header). Uploads fail closed: with Redis down the answer is the same 429 with `params.seconds` 5.
- `unavailable` (503): `S3_BUCKET`, `S3_ACCESS_KEY` and `S3_SECRET_KEY` are not all set, or the store did not answer. Locally run `bun run services:up` and copy the `S3_*` lines of `.env.example`.
- `unprocessable` (422): an avatar could not be decoded or is smaller than 64 px on its short side; nothing stays stored. Send a valid JPEG, PNG or WebP.
- `stalled` (408): the client sent nothing for 60 seconds during the upload; send it again and keep the connection moving.
- `range-not-satisfiable` (416): the `Range` starts past the end; `Content-Range: bytes */<size>` carries the size.
- A guest or a refused token is 401 `auth.errors.unauthenticated`, and a request with no workspace header 400 `workspaces.errors.workspace-required`.

## `AUDIT_IP_KEY` must be at least 32 characters (boot error in production)

**When:** the API refuses to start in production with an environment error naming `AUDIT_IP_KEY`.

**Why:** the audit log stores a keyed hash of each client address, and the key is mandatory in production. In development a built-in default is used.

**Fix:** set `AUDIT_IP_KEY` to a random secret of 32 characters or more (for example `openssl rand -hex 32`). Changing it later only breaks the correlation of old and new `ipHash` values.

## `validation.errors.invalid-cursor` (400) on `auditEvents` and `nodes`

**When:** `auditEvents` or `nodes` is called with an `after` that is malformed, or that came from a page read with another `filter` (for `nodes`, another folder, filter or sort too).

**Fix:** start again without `after`, then send each page's `endCursor` with the same `filter`.

## `nodes.errors.not-found` (404) for a folder that exists

**When:** `createFolder`, `renameNode`, `moveNodes`, `folders` or `nodePath` named an id that is not in the caller's own tree: malformed, unknown, of another workspace, or in another member's tree (an owner's or an admin's included).

**Why:** the four answer alike so that an id tells nothing, and a member's files are private until they are shared.

**Fix:** send the `x-storix-workspace` header of the workspace and an id from the caller's own `roots` or `folders`.

## `nodes.errors.conflict` (409) on `renameNode`

**When:** the `version` sent is not the folder's current one.

**Why:** the folder was renamed or moved since the client read it; the rename is refused instead of overwriting.

**Fix:** read the node again (`nodePath`, `folders`), then rename with its new `version`.

## `trash.errors.not-trashed` (409)

**When:** `restoreNodes` or `purgeNodes` got a node that is not in the trash (it was restored meanwhile). A node that went to the trash with a folder, not as an entry of its own, answers `nodes.errors.not-found` instead.

**Fix:** list the trash (`trash`) and act on its entries; to get a node back that went with a folder, restore the folder.

## `nodes.errors.name-taken`, `too-deep`, `cycle`, `move-too-large`, `root-locked` (409)

**When:** a sibling holds the name in any case (`name-taken`, field `name`); the folder would pass 16 levels (`too-deep`); a folder is moved or copied into itself or its own subtree (`cycle`); the moved folder holds more than 5,000 nodes (`move-too-large`); a root is renamed or moved (`root-locked`).

**Fix:** pick another name or destination. `too-deep`: flatten the destination. `move-too-large`: move the folder's sub-folders in turn (`moveNodes` takes up to 100 ids and applies all or nothing).

## `files.errors.key-unknown` (400) on `addFile`

**When:** `addFile` named a `key` (field `key`) that is not a recordable upload.

**Why:** the object is looked up under this workspace's `files` prefix, so a key of another workspace or of another kind (an avatar), a malformed key and a key never uploaded all fail alike; so does an empty object and a key a file already holds (a key is recorded once).

**Fix:** upload again with `PUT /media/files` in the same workspace (`x-storix-workspace`) and record the key it answers, once. For a second file, upload again.

## `bun run storage:sweep` exits 1

**When:** the script printed `no bucket`, `workspace <id>: not swept` or a count of objects `not removed`.

**Why:** without `S3_BUCKET`, `S3_ACCESS_KEY` and `S3_SECRET_KEY` there is nothing to sweep. A workspace whose database could not be opened or listed fails alone, the others are swept. An object the storage refused to delete (`storage sweep <id>: <key> not removed` on stderr) stays and is retried by the next run; a run also stops at 1,000 deletes per workspace (printed as `capped`, exit 0: the next run goes on). Blobs with `refs` 0 are removed only 24 h after their release, and never while a node or version holds the key.

**Exit 2, `N workspaces braked`:** a safety brake stopped a workspace on purpose (`storage sweep <id> stopped: …` on stderr): 10 or more old unrecorded keys with no recorded blob or over half of them (a wrong or stale `MONGO_URI` against the real `S3_BUCKET`), an object dated more than 5 minutes in the future (fix the host clock), or a mass of released blobs. A brake in the dry pass or the released step leaves the workspace untouched, but the future-date check can also fire during the orphan step, after the released blobs of that run were already removed. There is no override: check that the database and the bucket belong together, then run again.

**Fix:** set the bucket variables, or run the script again once the storage answers. Usage never needs the sweep: `bun run quota:reconcile` recounts it.

## `files.errors.not-a-file` (400) on `updateFile`

**When:** `updateFile` named a folder (field `id`).

**Why:** tags and metadata belong to files; a folder has neither.

**Fix:** send the id of a file. Folders are renamed with `renameNode`.

## `files.errors.not-a-file` (400) on `openFile`

**When:** `openFile` named a folder (field `id`).

**Why:** only a file is opened and noted among the recent files.

**Fix:** send the id of a file; list a folder with `nodes`.

## `nodes.errors.not-found` (404) on `setStarred` or `openFile`

**When:** the id is unknown, another member's, or (to star, or to open) a trashed node.

**Why:** favourites and recents belong to your own tree. A trashed node is treated as gone: it cannot be starred or opened, and its existing star or recent entry is hidden from `starred` and `recentFiles` until it is restored.

**Fix:** restore the node, or send the id of a node of your own tree. Unstarring a trashed node of your own works.

## `validation.errors.invalid-cursor` (400) on `starred` and `recentFiles`

**When:** `after` is not a cursor this list gave you.

**Why:** a cursor is bound to its list and to the member: `starred`'s cursor does not fit `recentFiles`, and another member's does not fit yours.

**Fix:** page with the `pageInfo.endCursor` of the same list, or start again without `after`.

## A picture's `cropsStatus` is `PROCESSING` or `FAILED` after `setFocalPoint`

**When:** the file was `READY`, and after a move of its focal point its `cropsStatus` stays `PROCESSING`, or is `FAILED` (its `status` stays `READY`).

**Why:** a `crops` job redoes the four crops; without a running worker `cropsStatus` stays `PROCESSING`, and if only it failed it is `FAILED` (the original and the previews stay readable and listed). Two quick moves queue two jobs: `cropsStatus` can read `READY` for a moment while the second still runs, and the crops follow the last point. The stuck sweep queues a crops job lost this way again after 60 minutes.

**Fix:** start the worker (`bun run worker`), or call `setFocalPoint` again with the same point to redo the crops.

## `files.errors.not-renderable` (400) on `setFocalPoint`

**When:** `setFocalPoint` named a file that is not a JPEG, PNG or WebP picture (field `id`).

**Why:** only these have crops. A PDF has previews only, and any other type has no rendition.

**Fix:** send the id of a picture. A folder is `files.errors.not-a-file`.

## `files.errors.invalid-focal` (400) on `setFocalPoint`

**When:** `x` or `y` is not a number from 0 to 1 (field `focalPoint`).

**Why:** the point is a fraction of the picture from its top left corner, not a pixel position.

**Fix:** divide the pixel position by the picture's width and height, or send `focalPoint: null` to put the point back at
the centre.

## `files.errors.copy-too-large` (409) on `copyNodes`

**When:** the folders to copy, with everything under them, hold more than 5,000 nodes in one call.

**Why:** a copy makes one node per source node in one transaction, so its size is bounded like a move's.

**Fix:** copy the folder's sub-folders in turn. Nothing was copied.

## `validation.errors.invalid-input` (400) on `removeMember` or `renameWorkspace`

`removeMember` refuses with a field error on `transferTo` when the receiver is the member being removed, is unknown, belongs to another workspace, or already left. Nothing changes: the member stays and no file moves. A failure of the file transfer itself also fails the call and leaves the member in place: retry `removeMember`. Pass the member id of an active member, or omit `transferTo`.

`renameWorkspace` refuses a blank name or one over 100 characters. Only OWNER and ADMIN may rename (`auth.errors.forbidden` otherwise).

## `quotas.errors.exceeded` (413)

**When:** `PUT /media/files` or `addFile` would take the workspace past its `quotaBytes`.

**Why:** the `PUT` compares the declared `Content-Length` (95 MiB when the body is chunked) with what is left, before reading the body, so no object is stored. `addFile` checks again atomically when it records the file, discards the object and writes a `quota.exceeded` audit event. Bytes shared by copies count once.

**Fix:** free space or raise the quota with `bun run workspace:quota <slug> <bytes|20GiB|default>`. After a crash, `bun run quota:reconcile` recounts every workspace.

## `nodes.errors.not-a-folder` (400)

**When:** the `parentId` of `createFolder` or `moveNodes` names a node that is not a folder (field `parentId`).

**Fix:** send the id of a folder of the caller's own tree.

## A file stays `PROCESSING`, or ends `FAILED`, after `addFile`

**When:** a JPEG, PNG, WebP or PDF recorded by `addFile` has no `thumb` or `preview` (`GET /media/files/<key>/thumb` is 404), and `status` is `PROCESSING` or `FAILED`.

**Why and fix:**
- `PROCESSING` for long: no worker consumes the `renditions` queue. Run `bun run worker` (dev) or `bun --no-install dist/worker.js` (production) with the API's `REDIS_URL`, `S3_*` and `MONGO_URI` setting. The job waits in Redis and runs once a worker starts.
- The worker exits 1 at boot: `REDIS_URL` or the `S3_*` settings are missing. Set them like the API's.
- `FAILED`: the previews could not be made. A size stored before the failure (the store failed midway, or the crops of an earlier focal point) is still served at `/media/files/<key>/<size>` (a crop at `File.cropsKey`): it is a valid rendition of the same original, kept on purpose, while `renditions` lists nothing until the file is `READY`. A picture that is corrupt or has too many pixels (over 50 million) fails at once; a transient error (bucket or database down) is retried 4 times with backoff first. The original is untouched and downloadable at `/media/files/<key>`. Fix the cause, then upload the file again.
- `FAILED` right after `addFile`: Redis refused the job, so no preview will come; the file itself is recorded and downloadable.
- Without `REDIS_URL` a file stays `READY` with no previews: that is the setting, not a fault.


## `notifications.errors.push-unavailable`

`subscribePush` answers 503.

**When:** the API has no Web Push key file: `VAPID_KEYS_FILE` is unset, or names a file that is not there.

**Fix:** generate the pair and set `VAPID_KEYS_FILE` ([deployment.md](deployment.md#web-push)), then redeploy. A file that is there but readable by others, or malformed, stops the boot with `WebPushConfigError`: `chmod 600` it.

## `tokens.errors.*` on `mintAccessToken` or with a `stxt_` token

- `tokens.errors.unavailable` (503): Redis does not answer. Restore the `REDIS_URL` service; no token is accepted meanwhile.
- `tokens.errors.invalid` (401): the token is unknown, expired (`ttlSeconds`, 15 minutes by default) or ended by `revokeAccessToken` or by a change of the client app. Mint a new one. On `mintAccessToken` it means the app changed while the token was being made: call again.
- `tokens.errors.origin` (400 on mint, field `origin`): the origin is not exactly one of the client app's `allowedOrigins`. 403 on use: the request comes from another origin than the token's.
- `tokens.errors.mode` (403): a `READ` token was used to upload. Mint an `UPLOAD` one.
- `tokens.errors.outside-folder` (403): the target is not inside the token's folder, or that folder is in the trash.
- `tokens.errors.client-inactive` (403): the client app is disabled, revoked or no longer holds `TOKENS_MINT`.
- `client-apps.errors.forbidden` (403) on `mintAccessToken`: the client app lacks `TOKENS_MINT`. A person calling it gets `auth.errors.forbidden`.

## `AI_PROVIDER=<provider> needs <NAME>`

The API, the worker or the sweep stops at startup.

**When:** `AI_PROVIDER` is set without `AI_MODEL`, `ollama` without `OLLAMA_BASE_URL`, or `anthropic` without `ANTHROPIC_API_KEY_FILE`.

**Fix:** set the named variable, or unset `AI_PROVIDER` to run without AI ([deployment.md](deployment.md#ai-tags-and-ocr)).

## `ANTHROPIC_API_KEY_FILE cannot be read` or `does not hold a key`

**When:** the file is missing, not readable by uid 1000, empty or holds more than one word. In the deploy stack, `ANTHROPIC_KEY_PATH` unset mounts `/dev/null`.

**Fix:** write the key file (mode 600, owned by uid 1000) and set `ANTHROPIC_KEY_PATH`.

## A workspace turned AI on and files get no tags

**When:** the `worker` does not run, the month's number of files is used up (`workspaceAi.usedThisMonth`), the files are not pictures or PDFs without text, or older files still wait for the storage sweep.

**Fix:** read the `worker` logs for `ai job ... failed`. A blob the model could not read is marked `failed` and is not sent again.

## `KEY_FILE: readKeyFile: others than its owner can read or write the key file; chmod 600 it`

`local-backup` exits 1 before any part runs. The same applies to `KEY_FILE: readKeyFile: there is no key file there; write one with nxgt-mongo-backup keygen`.

**When:** `LOCAL_BACKUP_KEY_PATH` is not set (the container then gets `/dev/null`), or the file is readable by its group or by others, or not by uid 1000.

**Why:** the job never writes a backup without a key that only its user can read.

**Fix:** set the key up as in [deployment.md](deployment.md#one-time-setup): mode 0600, owned by uid 1000.

## `not enough free disk space at /backups: 4.2 GiB left, 5 GiB needed`

**When:** a part of `local-backup` is about to start and the backups folder, or the container's `/tmp`, is on a nearly full disk.

**Why:** filling the disk would stop the database as well.

**Fix:** free disk space on the server (old images and build cache first), then run the job again.
