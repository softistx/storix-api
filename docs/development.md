# Development

See [troubleshooting.md](troubleshooting.md) for the messages the server and its scripts print.

## Install

`@softistx/*` and `@nxgt/*` packages all come from npmjs; no token is needed.

```sh
bun install
```

## Run

`bun run dev` runs `docker compose up` for MongoDB (a one-node replica set, transactions need
one), Redis, Mailpit and SeaweedFS, waits until they are healthy, runs the one-shot
`mongo-init` (it starts the replica set and waits for its primary), then starts the API in watch
mode. Each service has CPU and memory limits and a light healthcheck (every 30 s, a TCP probe or a
ping), so the stack stays cheap while it idles. Start it with `bun run services:up`, not a bare
`docker compose up`: the one-shots `mongo-init` and `media-bucket` sit in the `init` profile. `GET /health` answers 200; `GET /ready` answers 503 while MongoDB does not.
The services keep running when the API stops: `bun run services:down` stops them.

| Service   | Host port               | Use                                                               |
| --------- | ----------------------- | ----------------------------------------------------------------- |
| MongoDB   | 27019                   | `mongodb://localhost:27019/?replicaSet=rs0&directConnection=true` |
| Redis     | 6381                    | rate limits, queues, tokens                                       |
| Mailpit   | 1027 (SMTP), 8027 (web) | every mail of the dev stack                                       |
| SeaweedFS | 8333                    | S3 API, `storix-dev` / `storix-dev-secret`, bucket `storix-files` |

Each port is overridable in `.env` (see `.env.example`).

### The worker

`bun run worker` (`src/worker.ts`) starts the queue worker beside the API: it consumes the `renditions` queue that
`addFile` fills. It needs the same `REDIS_URL`, `S3_*` and `MONGO_URI` settings as the API (it exits 1 without Redis or the
bucket) and shares the dev services (`bun run services:up`). Without it, a JPEG, PNG, WebP or PDF recorded by `addFile`
stays `PROCESSING`. In production run `bun --no-install dist/worker.js` (`bun run build` writes it with `dist/server.js`)
in a second container; SIGTERM waits up to 20 seconds for running jobs. The specs start their own worker over the spec
Redis (`filesWorld({ renditions: true })`). The PDF renderer needs `pdfjs-dist` and `@napi-rs/canvas`, both prebuilt.

## The green bar

`bun run verify` runs, in order: `generate`, `schema:print --check` (`schema.graphql` is
committed and must match), `check:ci` (Biome, `lint:promises`, `context:check`, `deps:check`), `bun check`, the
tests, the build. `bun test` needs no Docker: `test/setup.ts` starts an in-memory MongoDB
replica set.
- `context:check`: every error code declared with `defineCodes` has a row in `CONTEXT.md`.
- `deps:check`: no file outside `src/core/identity/**` and `src/config/auth.ts` imports a
  `@softistx/janus*` package (the identity seam, plan §3.11), and none outside `src/core/identity/**` and
  `src/config/clavix*.ts` imports `@softistx/alxia-clavix`.
- `workspace:quota <slug> <bytes|20GiB|default>` sets a quota; `quota:reconcile` recounts every workspace's usage and fixes any drift; `retention` purges old trash and drops old file versions; `storage:sweep` removes unreferenced storage (see the orphan sweep below).
- `clavix-links:import --file mapping.jsonl [--dry-run]` links users imported into Clavix to their accounts, from the import's mapping, where the subject is not the account id. It only inserts, and exits 1 when a row is left unlinked: unknown account, a subject linked to another account, an account another subject already took by its address, or an existing Clavix user with an unverified address. The `clavix-links-backfill` migration links every account to the subject of the same id under `CLAVIX_ISSUER`; in production it fails without that variable.
- `clavix-links:check` reads only: it counts the accounts that have a link whose subject the provider knows, lists the others by account id and exits 1 when there is one ([deployment.md](deployment.md#sign-in-cut-over)). It needs the `CLAVIX_*` settings.
- `invitations:provision-pending [--dry-run]`, run once at the cut-over to Clavix, creates on the tenant the invitee of every pending invitation (Clavix sends no mail). It needs the `CLAVIX_*` settings, may be run again, prints counts only (never an address or a code) and exits 1 when an address could not be provisioned.
- `verify:pr` selects the specs that are, or import, a changed file (`src/scripts/affected-tests.ts`);
  a change to shared infrastructure runs them all.

## Migrations and indexes

- `bun run db:migrate` applies the pending core migrations (the `translations` rows for now) and the workspace migrations on every workspace database (a failing workspace is reported and exits 1, the others still run). Flags: `--dry-run` lists them, `--status` lists every id with its state (applied, pending, missing), `--rollback-to <id>` undoes everything after `<id>` (the migration `<id>` itself stays applied).
- `bun run db:sync` creates the indexes and validators of the core collections and of the identity's own (janus's users, sessions, tokens, relations and invitations; `--dry-run` previews). Outside production the server syncs the identity's collections at boot, before the migrations; in production only with `MONGO_AUTO_SYNC`, otherwise `db:sync` is the deployment step.
- A new error code needs its `defineCodes` entry, a migration with both languages, and a CONTEXT.md row: `coverage.spec.ts` and `bun run context:check` fail otherwise.
- A migration that creates codes undoes them with `removeTexts`; one that rewords codes an earlier migration created undoes the rewording with `restoreTexts(previous)` (`@softistx/alxia-i18n`, over `translations.store.ts`).

## Boot and deploy

The boot rule, once: outside production the server applies the pending migrations itself. In production it refuses to start while a migration is pending (`MigrationsOutOfSyncError`), since the migration is a deployment step, not something every instance races to do. A migration recorded in the database but not in the build (a newer build already ran it) logs a warning, applies nothing (in dev too) and the server starts, so an old instance restarting during a rollout or a code rollback still comes up. Then the server loads the translations and refuses to start when a code has no text in the fallback language. Each message is in [troubleshooting.md](troubleshooting.md).

```sh
# Deploy: schema first, then data, then code
bun run db:sync                      # indexes and validators (core + identity)
bun run db:migrate                   # pending migrations
# ...roll out the new version

# Rollback: data first, from the NEWER build (the old one refuses ids it does not list), then code
bun run db:migrate --status          # list the ids
bun run db:migrate --rollback-to <id>  # undo everything after <id>
# ...roll back to the previous version
```

## Accounts

Accounts live behind the `Identity` port (`src/core/identity`). `src/config/auth.ts` builds the port the server runs:
requests are authenticated by the identity provider (Clavix), and janus stays the directory of accounts and the store of
invitations. Nothing outside the seam imports either (`bun run deps:check`).

- **Settings**: `CLAVIX_ISSUER`, `CLAVIX_AUDIENCE`, `CLAVIX_API_ORIGIN`, `CLAVIX_SCOPE`, `CLAVIX_WEBHOOK_SECRET_FILE`, `CLAVIX_MACHINE_CLIENT_ID` and `CLAVIX_MACHINE_SECRET_FILE`, all set or all absent. Production requires them. Without them (development, specs) a guest stays a guest and a request with a credential is 503. The `*_FILE` variables hold the path of a file readable by its owner only.
- **The token**: an access token bound with DPoP (`requireDpop`), verified with its proof by `@softistx/alxia-clavix`'s guard (`src/config/clavix.ts`). Accepted proofs are remembered in Redis (`storix:dpop`), in memory without `REDIS_URL`. Never call the verifier directly: it checks neither the binding nor the proof.
- **The viewer**: a user token only (a machine token is refused). The profile is read from the provider's users API and cached 60 seconds (`storix:clavix-profile`); it must be active. The machine client needs both `clavix:users` (invitations) and `clavix:users.read` (profiles): without the second, every signed-in request is 503. The account is the one linked to the token's issuer and subject; else the account of the verified address, created when there is none, then linked. The account is read on every request and must be active.
- **Refusals**: no `Authorization` header is a guest; a refused credential is 401 `auth.errors.unauthenticated`; a dependency down is 503 `identity.errors.unavailable`.
- **Fresh proof**: `assertFresh` reads the token's `auth_time` (10 minutes); a token without it is never fresh. `hasSecondFactor` comes from the token's `acr` and `amr`.
- **Webhooks**: `POST /webhooks/clavix` drops the cached profile on a user's change, disabling or deletion. Nothing is deleted.
- **What janus keeps**: the users, sessions, tokens, API keys and TOTP secrets stay in the database, unread by sign-in, for a rollback.
- `TOTP_KEYS` seals those authenticator secrets: `id:key`, each key 32 random bytes in base64 (`openssl rand -base64 32`), comma-separated. Optional; keep the production value for a rollback, since a lost key makes every enrolled second factor unreadable.
- `AUDIT_IP_KEY` keys the hash of the client address kept in the audit log (see "Audit log"): 32 characters or more, required in production, a development default elsewhere.
- `MAIL_TRANSPORT` is `smtp` (the production default) or `api` (bumail's Mail API: `BUMAIL_URL` and the key file `BUMAIL_API_KEY_FILE`, see [deployment.md](deployment.md#mail); `bumail` is a deprecated alias of `api`); `MAIL_URL` (`smtp://` or `smtps://`) is the smtp transport's server and, unset with no transport named, the mails are printed to the console (tokens print as `<hidden>` outside `NODE_ENV=development`). `UI_ORIGIN` starts every link of a mail and `MAIL_FROM` is the sender. The API sends invitation mails only; their link opens the UI's `/invitations/accept`, which reads the code from the fragment (`#<code>`).
- A per-IP limit (`src/http/rate-limits.ts`, `@softistx/redis` `defineRateLimit`) guards `createWorkspace` and the invitation code operations `invitationPreview` and `acceptInvitation` (`RATE_LIMIT_INVITATION_CODE`, `30/900`); `issueInvitation` and `resendInvitation` are limited per inviter, not per address (`RATE_LIMIT_INVITATION_SEND`, `50/3600`); a client app's requests are limited per client id, before its binding is read (`RATE_LIMIT_CLIENT_REQUEST`, `600/60`): 429 `auth.errors.rate-limited`. `RATE_LIMIT_WORKSPACE_CREATE` is `10/3600`, all as `<attempts>/<seconds>`. `REDIS_URL` is required in production; unset, nothing is limited. A Redis error lets the request through, logged. The limit specs start a real Redis (`redis-memory-server`): set `REDISMS_DOWNLOAD_DIR` to reuse a cached build.

## Workspaces, members and roles

A workspace is the tenant: a row in the core database (`workspaces`) and a database of its own
(`<MONGO_WORKSPACE_PREFIX><id>`). `src/config/tenancy.ts` builds the `@softistx/alxia-tenancy` store, `src/config/access.ts`
the permission catalogue (`@softistx/alxia-access`), and `src/http/context.ts` hands each resolver a `ctx.guard`.

- A request names its workspace in the **`x-storix-workspace`** header, by id or by slug. Without it a workspace operation is 400 `workspaces.errors.workspace-required`. An unknown workspace, a workspace the caller does not belong to and one that is not open yet are all 404 `workspaces.errors.not-found`: a caller learns nothing about a workspace they are not in.
- Roles are `OWNER`, `ADMIN`, `MEMBER`. Modules declare `permissions` and `defaultGrants`; OWNER holds every permission. `owners:manage` is the owners' alone: only an OWNER makes, demotes or removes an owner. A workspace always keeps an owner (409 `workspaces.errors.last-owner` on leaving, demoting or removing the last one, concurrent changes included).
- A resolver of a workspace opens with `requireWorkspacePermission(ctx, "<area>:<action>")` or `requireWorkspaceMember(ctx)` (`src/core/access`). Order of refusals: 401, 400, 404, 403. `changeMemberRole` and `removeMember` also need a fresh proof (`assertFresh`: 403 `auth.errors.step-up-required`, then a new sign-in at the provider), checked after the permission. `leaveWorkspace` asks for no step-up (owner decision, 2026-11-14). `updateWorkspace(input: { name, logoKey, iconName })` changes the display name and the icon (`workspace:manage`: OWNER and ADMIN); the slug and the id never change. A field left out is kept, `null` removes a logo or an icon (never the name), and setting one of the two clears the other. A name is audited as `workspace.rename`, a logo or an icon as `workspace.picture`; an empty change writes and records nothing. A `logoKey` must be an object stored under this workspace's `logos` folder; the replaced object is deleted after the write. `renameWorkspace(name)` is deprecated and takes the same path.
- `createWorkspace` writes the workspace (`provisioning`) and its creator as OWNER in one transaction, builds the workspace's database, then opens it (`active`); a failure takes the rows back out. A crash between the transaction and the opening leaves a `provisioning` workspace that keeps its slug; `bun run provisioning:finish` (hourly in the `jobs` service) finishes those older than an hour: database built, workspace opened, the owner's set-up run. It removes nothing and exits 1 when one could not be finished. Building a database needs the connection's user to be allowed to create databases and indexes (`dbAdmin` on `storix_ws_*`): in production the deploy sets it up.
- The context cannot name `typeof tenancy` (its type is built from the registered modules, whose resolvers are typed by the context): `ctx.tenancy` and `scope` are the plain ports of `src/core/access/ports.ts`, and a resolver casts `scope.core` / `scope.mongo` to its module's typed handle.

## Invitations

An admin invites an address into the request's workspace; the invitee accepts with the code of the mail and becomes a member. The fields (`invitations`, `issueInvitation`, `resendInvitation`, `revokeInvitation`, `invitationPreview`, `acceptInvitation`) and their store are janus's (`auth.invitations`, `@softistx/janus-graphql`'s `invitationResolvers`); `src/core/invitations` says who may invite and adds the accepted account to the workspace.

- The scope of an invitation is the workspace id, and it must be the workspace of the `x-storix-workspace` header: any other scope is 404 `invitations.errors.not-found`. Every owner-side field needs `members:manage` (`ADMIN` and `OWNER`); inviting as `OWNER` needs `owners:manage`. `issueInvitation` and `revokeInvitation` also need a fresh proof (403 `auth.errors.step-up-required`), after the permission. The role is the `WorkspaceRole` enum (`OWNER`, `ADMIN`, `MEMBER`) on `issueInvitation`, the `invitations` filter and every invitation type.
- The code is 43 characters of which only the sha256 is stored. It lives 7 days (`INVITATION_LIFETIME`), serves once, and reaches the invitee's inbox only (`#<code>` in the link to `UI_ORIGIN/invitations/accept`: the fragment never reaches a server): the response of `issueInvitation` carries `code: null`. A workspace holds at most 200 pending invitations (409 `invitations.errors.limit`) and one per address: issuing again for the address retires the earlier one, as does `resendInvitation` (new code, old one dead). A refused code is 400 and says why when it names a real invitation: `invitations.errors.expired` (past its 7 days), `invitations.errors.already-accepted`, `invitations.errors.revoked`; a code that names none (unknown, malformed, replaced by a resend, or of a workspace that is not open) is `invitations.errors.invalid`. janus refuses all of them as `INVITATION_INVALID` and names why in `extensions.reason` (`unknown`, `expired`, `accepted`, `revoked`); `invitationRefusal` maps it to the codes above. The link is `UI_ORIGIN/invitations/accept#<code>`: the code is in the fragment, never a `?token=` parameter.
- `acceptInvitation(code)` needs a signed-in person (401 to a guest) whose verified address is the invited one (403 `identity.errors.email-unverified`, 403 `invitations.errors.wrong-address`). It claims the invitation, joins the workspace and gives the claim back when joining fails; a member keeps their role. A process killed between the claim and the join leaves the invitation `accepted` with no member: the account that claimed it (`acceptedBy`) may call `acceptInvitation` again and is joined, from a minute after the claim (the first request may still be running), while the invitation has not lapsed, and only when the workspace holds no member row for it at all, so a removed or departed member never returns this way (an admin invites them again). `invitationPreview` still answers `already-accepted` for such a code. It makes no account and takes no password: the provider signs people up. An address that is already a member cannot be invited (409 `invitations.errors.already-member`).
- `invitationPreview` and `acceptInvitation` are open to whoever holds a code: counted per client address (`RATE_LIMIT_INVITATION_CODE`). Sends are counted per inviter (`RATE_LIMIT_INVITATION_SEND`); a refused request sends no mail.
- `issueInvitation` first creates the invitee on the Clavix tenant (machine client, no mail from Clavix). Clavix unreachable is 503, and nothing is stored or mailed. A resend provisions nothing.
- The owner side's SDL is janus-graphql's own (`node_modules/@softistx/janus-graphql/graphql`, read by `codegen.ts`), with its `@authenticated`, `@fresh` and `@permission` declarations: they do nothing here, `authorize` (`src/core/invitations/invitations.hooks.ts`) is the guard.

## Teams

`src/modules/teams` keeps the workspace's teams in its own database (`teams`: `name`, `memberIds`). The fields: `teams`, `team(id)`, `createTeam`, `renameTeam`, `setTeamMembers`, `updateTeam`, `deleteTeam`.
- `updateTeam(id, input: { name, memberIds })` saves the name and the members in ONE Mongo transaction (a field left out is kept). A refusal (`name-taken`, `member-unknown`, `not-found`) changes nothing; it audits `team.rename` when the name changed and `team.set-members` when the list was sent. `renameTeam` and `setTeamMembers` stay for single changes.

- `teams:read` is held by every role; `teams:manage` (every mutation) by `OWNER` and `ADMIN`, granted by the module's `defaultGrants` like `members:manage`. No step-up.
- A name is trimmed, 1 to 100 characters, and unique in the workspace ignoring case (a unique index with collation `en`, strength 2): 409 `teams.errors.name-taken`. A team may be renamed to its own name in another case.
- `memberIds` are `Member.id`s. `setTeamMembers` replaces the list, drops repeats, and refuses every id that is not a current member of the request's workspace (400 `teams.errors.member-unknown`, nothing changes).
- A team of another workspace is 404 `teams.errors.not-found`: the request's workspace database is the only one a resolver reaches.
- A member who is removed or leaves is taken out of every team: the kernel cannot import a business module, so the app's wiring (`src/config/wiring.ts`) hands the listeners (`teamsOnRemoved`, `nodesOnHandover`, `nodesOnJoin`) to the request context (`ctx.members`), and `removeMember` and `leaveWorkspace` call them once the membership has ended. No module keeps a registry of its own. `removeMember(transferTo:)` names another current member who receives the leaver's files: `nodes` provides the listener (`nodesOnHandover`) that moves the leaver's root under the receiver's root as a folder `Files of <name>` (numbered when taken) and gives every node under it, trashed ones included, to the receiver, in one transaction; the receiver is checked before the membership ends (400 `validation.errors.invalid-input`, field `transferTo`). Without it the files stay with the leaver's account. The transfer runs before the removal commits (the handover listeners, run inside the core transaction through `endMembership`'s `beforeCommit`): when it fails, `removeMember` fails, the member stays and no `transferredTo` is audited; `transferredTo` is recorded only when files moved (the leaver had a tree). Handover listeners are not atomic with each other: files an earlier listener moved stay moved when a later one fails. The nodes and core databases are separate, so a core commit that fails right after a successful transfer leaves the files moved while the member stays; calling `removeMember` again settles it (the leaver then has no tree). A removal listener that fails is logged and never undoes the removal; the `Team` view only ever lists current members, so a missed clean-up stays invisible.

## Files storage (`/media`)

`src/core/storage` mounts `@softistx/alxia-media` at `/media` after the auth middleware (`src/app.ts`), over one private bucket (`S3_BUCKET`, bound with `@softistx/s3`; SeaweedFS locally, `bun run services:up`). Without `S3_BUCKET`, `S3_ACCESS_KEY` and `S3_SECRET_KEY` every route answers 503 `storage.errors.unavailable`.

- `PUT /media/<kind>` stores the raw body (send `Content-Length`) and answers `{ key, contentType, size }`; `GET /media/<kind>/<key>` streams it with `Range`, `ETag` and `If-None-Match` (206, 304, 416).
- Kinds (`storage.kinds.ts`): `files` takes any type up to 95 MiB (known signatures sniffed; a type outside the inline-safe list is served as a download) and `avatars` takes JPEG, PNG and WebP up to 10 MiB, stores only its `64` and `256` px squares (EXIF dropped, `keepOriginal: false`), and `logos` takes the same types up to 1 MiB, stored as sent and outside the quota. All use `Cache-Control: private, no-cache`, so a reader who lost access is refused on the next use.
- Every object is stored at `workspaces/<workspaceId>/<kind>/<key>` (`keyPrefix`): the `x-storix-workspace` header picks the prefix, so a key of another workspace is a 404. Any member may upload; a `files` object is read only while a live node of the caller's own tree holds its key (the app hands the routes the `files` module's `fileReader`, so the kernel stays free of business modules and holds no global state; `avatars` stay readable by members). `logos` differ (`storage.logos.ts`): only `workspace:manage` uploads one, none in a suspended workspace, and a read takes its prefix from the workspace that shows the key, not from the header, for any member of it.
- Uploads are limited per account and workspace, 30 a minute with a burst of 60 (`@softistx/redis`, `storage.limit.ts`); unlike the sign-in limits it fails closed when Redis does not answer. Unset `REDIS_URL` limits nothing.
- Every refusal is `/graphql`'s error shape with a `storage.errors.*` code (CONTEXT.md, docs/troubleshooting.md).
- The specs go through `app.fetch` on a real SeaweedFS (`@softistx/s3/testing`, downloaded once, no Docker) and a real Redis.

## Folders

`src/modules/nodes` keeps the workspace's tree in its own database: one `nodes` collection for folders and files. The fields: `roots`, `folders(parentId)`, `nodePath(id)`, `node(id)`, `nodes(parentId, …)`, `createFolder`, `renameNode`, `moveNodes` (and `addFile`, below).

- **A private root per member.** Each member owns one root folder, "My files" (`parentId` null, `ancestors` empty). Nothing in another member's tree is readable: an owner and an admin included, it is 404 `nodes.errors.not-found`, like an unknown or malformed id (sharing, a later slice, widens that one rule). `nodes:read` and `nodes:manage` are held by `ADMIN` and `MEMBER` (and `OWNER`, who holds all).
- **Made at joining.** `nodes` provides `nodesOnJoin`, the app's wiring (`src/config/wiring.ts`) hands it to the members kernel, and `memberJoined` runs the listeners once the membership is written (the workspace's creator, an accepted invitation). It is also made on the first `roots`, `createFolder` or `moveNodes`, for a member who joined before the module existed or whose set-up failed; two makers at once leave one (a unique index per owner).
- **Names** are trimmed, 1 to 255 characters, with no `/`, `\` or control character, and not `.` or `..` (400 `validation.errors.invalid-input`, field `name`). They are unique among the live siblings of a parent ignoring case (collation `en`, strength 2): 409 `nodes.errors.name-taken`.
- **Depth** is at most 16, a root being 1: 409 `nodes.errors.too-deep` for a create or a move that would pass it (a move counts the deepest node of the subtree).
- **`ancestors`** lists the ids from the root to the parent, so a subtree is one index read. A move rewrites the `ancestors` of the whole subtree in one transaction, up to 5,000 nodes (409 `nodes.errors.move-too-large`). A folder moved into itself or its own subtree is 409 `nodes.errors.cycle`. A root is never renamed nor moved (409 `nodes.errors.root-locked`). A parent that is not a folder is 400 `nodes.errors.not-a-folder`.
- **Owner.** `Node.ownerId` is the account id the node stores (`nodes.ownerId`, the account that owns the root it sits under; nothing new is migrated), and `Node.owner { accountId name }` its display name, read through the identity port's `accounts.byIds` behind one per-request DataLoader (`nodes/data-loaders/owner.data-loader.ts`), so a page of nodes makes one lookup. An account that is gone, or an identity store that cannot answer, gives `owner: null`, never an error. It needs the same `nodes:read` as the node.
- **Concurrency.** `renameNode` carries the `version` read with the node and refuses a stale one (409 `nodes.errors.conflict`: a rename or a move came first). Every write that changes the shape of a tree (create, move) first raises the root's `treeRev` in its transaction, so two of them at once conflict and the later one runs again on the result of the earlier one: no cycle, no stale `ancestors`. `moveNodes` is all or nothing (1 to 100 ids; a node selected with its own parent moves with it, once; a node already in the folder is left as it is).

## Files (`addFile`, `node`, `nodes`)

`src/modules/files` records an upload; `src/modules/nodes` lists. `addFile(input: { key, name, parentId, onConflict })` needs `nodes:manage`. It opens the object under `workspaces/<workspaceId>/files/<key>` (`storedObject`: type and size come from there; a missing, empty or foreign object is 400 `files.errors.key-unknown`, an unreachable bucket 503), then in one transaction raises the tree's `treeRev`, writes the `blobs` row (unique `key`: a second recorder loses with `key-unknown`) and the `FILE` node. `REFUSE` is `nodes.errors.name-taken`; `KEEP_BOTH` picks `stem (n).ext` and tries again up to 3 times if a writer took the name first. The audit event is `file.add` (parent, type, size; never the key).

- **`nodes(parentId, filter, sort, first, after)`**: folders first, then the sort keys (`NAME`; `DATE` is `updatedAt`; `SIZE` then name; `KIND` is the family then name), then `_id`, in the direction asked, so the order is total. `families` is any of, `tags` all of, `name` a case-insensitive contains. The cursor is a keyset of the last row's sort values, bound to the folder, filter and sort by a hash: another listing's cursor is 400 `validation.errors.invalid-cursor`. A row added meanwhile never repeats or skips a row of the walk.
- **`family`** comes from the MIME type (`rules/family.rules.ts`); unknown types are `OTHER`. `tags` and `meta` are stored, set by a later slice. `status` is `PROCESSING` for a JPEG, PNG, WebP or PDF until the renditions worker has rendered its `thumb` and `preview` and, for a picture, its four crops; `setFocalPoint` on a `READY` file leaves `status` `READY` and sets `cropsStatus` (stored, null meaning "as `status`"; `cropsStatusOf` in `nodes/utils/views.utils.ts` derives the GraphQL value) to `PROCESSING` while the crops are redone, then `READY` (or `FAILED` when only they failed; the original and the previews stay listed); a file that is not `READY` goes `PROCESSING` with the full job as before, and `READY` for any other type or when `REDIS_URL` is unset.
- **The bucket** reaches the resolvers through the GraphQL context (`ctx.media`), the same one `/media` uses.
- **Favourites and recents** (`services/favourites.service.ts`, `services/recents.service.ts`, `services/personal.service.ts`): the `stars` and `recents` collections hold one row per account and node. Both lists page the rows newest first by a keyset cursor `[date, _id]` bound to the list and the member, look up the nodes in batches of 100 and skip rows whose node is trashed, gone or not the member's, so a restore brings them back and a trash writes nothing. `recents` keeps 200 per member (the oldest are removed when one is noted). `addFile` notes the upload after its commit; if noting fails it is logged and the upload stands. `setStarred` and `openFile` record no audit event: they are a member's own preferences.

## File versions, trash and retention (`retention`)

A file's versions are rows of the `versions` collection (`src/modules/files/services/versions.service.ts`). Numbers are gap-free per file: they are read as last + 1 inside the transaction that holds the owner's tree lock, so a rolled-back write leaves no gap, and the unique `{fileId, number}` index backs it. Each version row and each node holds one `refs` of its blob; a restore adds a row for an older blob and stores no object. `usage.versionBytes` counts the blobs held only by versions. `bun run retention` (`retainTrashAll` then `retainAll`; schedule it hourly from the host) purges trash entries older than the workspace's `trashDays` and drops, per file, versions beyond the newest `versionsMax` or older than `versionsDays`, never the current one; the blobs it releases go with the next `storage:sweep`. The settings are `Workspace.settings` (defaults 30, 20, 90), changed by `updateWorkspaceSettings` (`workspace:manage`); a run's options override them. The script prints how many workspaces and trash entries failed and exits 1 when any did (a host cron can alert on it); an entry purged or restored meanwhile is not a failure.

The trash indexes (`nodes_trash`, `nodes_trashed_at` for the retention scan, `nodes_trash_root`) of a workspace database are built when the workspace is provisioned (`prepare()` syncs it and runs the workspace migrations `2026-11-21-nodes-trash-indexes` and `2026-11-21-versions-indexes`, then `2026-11-24-nodes-listing-desc-indexes`, which also builds `nodes_processing`, the sweep's partial index on `renditionsAt`, and backfills `renditionsAt` from `updatedAt` on nodes already `PROCESSING`), and on first use of a collection while auto-sync is on (outside production, or `MONGO_AUTO_SYNC`). `db:migrate` also migrates every workspace database (`store.migrateTenants`: indexes synced first, then the workspace migrations), so a workspace that existed before these migrations is brought up to date by the deployment step, whatever `MONGO_AUTO_SYNC` says. `db:sync` still covers the core database and the identity's collections only. `2026-11-21-workspaces-settings` is a core migration (`db:migrate`) and adds the settings to existing workspaces.

**Usages** (`src/modules/usages`): `usages` rows of the workspace database, keyed by (app binding, reference, file). `setFileUsage` writes under the owner's tree lock, so a concurrent trash or purge sees the row or refuses the write. `trashNodes` calls `assertNotUsed` in its transaction (skipped with `force`), `purgeNodes`, `emptyTrash` and the retention call `dropUsages`. Rows of revoked bindings stay and are ignored. `File.usages` and `usageCount` share one per-request loader. Events: `file.usage.set` (only when something changed), `file.usage.remove`.

**Trash** (`src/modules/trash`): `trashNodes` stamps the top node and its live subtree in one transaction under the owner's tree lock (`trashRootId` marks what went with a top entry); `ownedNode` answers 404 for a trashed node, so every read and write skips it, and `mayRead` refuses its keys. `restoreNodes` keeps the parent when live, else uses the root, and resolves the name with `freeName`. `purgeNodes`, `emptyTrash` and the retention delete an entry's subtree per transaction and release the blob holds. Blob counters follow `accounted` (`services/accounting.service.ts`): it reads each touched blob's state (live, trash, versions, none) before and after the write and moves `bytes`, `versionBytes` and `trashBytes` by the difference, which is what `quota:reconcile` recounts. Events: `node.trash`, `node.restore`, `node.purge` (parentId), `trash.empty` (entries, nodes), `workspace.settings` (the values set).

## Orphan sweep (`storage:sweep`)

`bun run storage:sweep` runs `sweepAll` (`src/modules/files/services/sweep.service.ts`, exported by the module's `public.ts`; the worker does not schedule it: the deploy stack's `jobs` service runs it hourly, elsewhere run it hourly yourself): per active workspace, `sweepWorkspace` removes first the blobs with `refs` 0, then the unrecorded objects. A released blob (`refs` 0 and `releasedAt` older than the 24 h grace window, `RELEASE_GRACE_MS`; a blob with no `releasedAt` is never removed) that no node or version still holds (such a blob is logged and kept) is deleted with a filter that matches only while `refs` is 0, then its object (`workspaces/<id>/files/<key>`) and every key under `<key>/` (its sizes) are deleted through the bucket. An unrecorded object (no blob holds its key) last written more than 75 minutes ago is removed with its sizes; each key is first claimed with a `refs` 0 blob, so a concurrent `addFile` of it (the claim sets `releasedAt` at claim time) either committed first (the claim conflicts and the object stays) or finds the claim and is refused `key-unknown`: an object recorded within the margin is never swept.

The claim is kept after the removal (a `refs` 0 blob): an `addFile` that opened the object just before the sweep removed it, and records after, still finds the blob and is refused `key-unknown`, so a blob whose object is gone cannot be recorded. The first run after the grace window removes the claim (and retries a failed object delete); it counts as `released`.

One sweep runs per workspace at a time, by a lease: a `sweepLocks` document (`_id: "sweep"`, `heldBy`, `until`) in the workspace's database, taken atomically (update when expired, else insert; a duplicate key means held) and given back only by its holder. It expires after 30 minutes, so a crashed run never blocks the next, and the run renews it between its steps (released blobs, orphans, stuck files); a run that finds it taken over stops there. A workspace another run holds is skipped, not failed: its report says `skipped` and the script prints "N workspaces skipped (another sweep held the lock)" and still exits 0. No host `flock` is needed. A claim a crash leaves is a released blob the first run after the grace window removes. Usage is not touched: `recountStorage` counts only `refs` above 0. The lease is also renewed on every page, the dry pass's included. A released-blob brake clears only when the data changes (there is no override).

**Safety brakes.** Each workspace starts with a dry pass, before any claim: it lists the old unrecorded keys (up to the cap) and stops the workspace (`braked`) when there are `ORPHAN_BRAKE` (10) or more of them and either no blob holds a ref (`refs` above 0) or they outnumber half of those recorded blobs (`ORPHAN_BRAKE_RATIO`): a wrong, stale or half-migrated database against the real bucket. The decision is taken once, so the run's own claims never lift it. An object whose `lastModified` is more than 5 minutes ahead of the host clock (`CLOCK_SKEW_MS`) also stops the workspace. A workspace braked by the dry pass is left untouched (the future-date check of the orphan step, run page by page, may fire after the released step has run); the released step stops alone (`braked`) when `RELEASED_BRAKE` (100) or more blobs are removable and they exceed twice the recorded ones. A run removes at most 1,000 objects per workspace and counts only what was removed (a failed delete is logged, counted `failed` and retried by the next run); a key whose objects no longer fit is left whole and the workspace is `capped`. The report carries `braked` and `capped`; the script prints both counts, exits 2 when any workspace braked (look at `MONGO_URI` and `S3_BUCKET`, then run again: there is no override, a brake clears once the data agrees) and exits 0 when only capped (the next run goes on). The bucket is `openBucket`'s, which now also exposes `list`. The `files` kind now declares its sizes (`thumb`, `preview`), and the sweep still removes them by listing the object's prefix, so a size written after its file was deleted is removed too.

The third step needs the renditions queue, so `storage:sweep` needs Redis (`REDIS_URL`); without it only the first two steps run. A file stays `PROCESSING` while its renditions job runs (a focal-point crops job settles `cropsStatus` alone, scanned by the sweep the same way with a `crops` job and its own partial index `nodes_crops_processing`); the job and the sweep stamp `renditionsAt` (never the user-visible `updatedAt`). A file `PROCESSING` for more than 60 minutes (`renditionsAt`, or `updatedAt` for a row an older build wrote without `renditionsAt`) has its job queued again (job id token `stuck<n>-<uuid>`, unique per attempt because `renditionRequeues` is reset by READY, a focal move and a new version; `renditionRequeues` +1, oldest first, at most 100 files per workspace and run); after 3 requeues it is `FAILED` (the original stays readable). A successful full renditions job is authoritative: it settles the blob's nodes `READY` even when they are `FAILED` (a queue backlog that outlived the retries), and `READY` or a new `PROCESSING` resets `renditionRequeues`. A queue that refuses a job stops the scan; the files left are reported as `nodesLeft` per workspace, the script prints the total and a nonzero total makes it exit 1.

**Logos.** After the files, `src/scripts/storage-sweep.logos.ts` removes, in each active workspace that is not suspended, the `logos` objects older than the same margin that the workspace does not show (uploaded and never set, or left by a failed deletion). The summary counts them apart, and a failure makes the exit code 1.

## Share links

`src/modules/links`. A link is a row of `links` in the workspace's database, and its token's SHA-256 is also in
`linkIndex` in the core database, which names the workspace of a token. The index is written outside the workspace's
transactions, and is deleted before the rows in a purge, so a failure leaves a link that opens nothing rather than a
token that outlives its link. A revocation removes the index row. A trashed node keeps its rows.

### Opening a link

`shareLink`, `openShareLink` and `linkNodes` are anonymous. Before the password is passed, `shareLink` answers only
`passwordRequired` and `retryAfter`, never a link id, a node, a workspace or a member.

Every use (not only the opening) checks: the token is in `linkIndex` and the row's hash matches, the workspace is active,
the link is neither revoked nor expired, the node and every folder above it are out of the trash, and both the link's
maker and whoever issued its current token are still members who own or edit the node. A node asked for must be inside
the linked one. Any failure is the same `links.errors.not-found`, with the same bytes. A grant reads this and nothing else.

**The grant.** `openShareLink(token, password)` answers 256 random bits. Redis keeps them under their SHA-256, with the
link, the token's hash and a digest of the password's hash. A grant lasts 30 minutes after its last use, at most 12
hours and never past the link's expiry. It ends when the link is revoked or re-issued, or its password changes. A link
without a password gives a grant too: `linkNodes` and media always need one.

**The BFF** keeps the grant in an `httpOnly` cookie scoped to `/s/<token>` and sends it in the `x-storix-link-grant`
header, never in a URL, on `/graphql` (with `x-storix-client` and `x-storix-proxy-secret`) and on
`/link-media/files/<key>[/<size>]`, the address of a file's bytes and renditions. `/link-media` answers the same ranges
and headers as `/media`, with `Cache-Control: no-store`, `X-Robots-Tag: noindex` and `Referrer-Policy: no-referrer`;
`/graphql` sends the last two too. `/media` never takes a grant.

**Downloads.** One download is the first time a grant reads a file's original bytes. Later ranges and repeats by the same
grant, renditions (`/<size>`) and `HEAD` count nothing. The count and the cap are one conditional write, so concurrent
downloads cannot pass `maxDownloads`. A spent link opens nothing new; a grant keeps reading the files it has counted.

**Limits**, per address (the forwarded one only with the proxy secret): resolving a link 60 a minute; passwords 5 in 10
minutes per address and link, and 50 an hour per link, past which the link is locked for 15 minutes
(`links.errors.locked`, with `retryAfter` and `minutes`). A locked link does not try the password. Without Redis, or when
it does not answer, nothing opens: `links.errors.unavailable` (503).

No token, password or grant is written to a database, the audit log or a log.

### Drop links

A link of mode `DROP` is made on a folder only, and its mode never changes. `maxFiles` (1 to 10,000), `maxBytes` and
`accept` (at most 20 MIME types or `type/*`) are optional, and refused on a `VIEW` link; `maxDownloads` is refused on a
`DROP` link. `received { files, bytes }` counts what the link took.

A `DROP` grant reads nothing: `linkNodes` and media reads are the usual not-found. `shareLink` answers `mode`, and with
the grant in `drop` what a form needs (`maxFiles`, `maxBytes`, `accept`, the per-file limit), never the workspace's
quota. A file is sent in two calls:

1. `PUT /link-media/files` with the raw body and the `x-storix-link-grant` header answers `{ key, contentType, size }`.
   Send `Content-Length`: a body without one is counted at the per-file limit (95 MiB) while it is checked.
2. `addDroppedFile(token, key, name)` records it in the folder. Only the grant that uploaded the key can, once. The
   file belongs to the link's owner, counts against the quota, gets its renditions, and a taken name is kept under
   `name (1)` as with any upload. The answer repeats the name sent.

The caps are claimed by one conditional write in the transaction that records the file, so concurrent uploads cannot
pass them and a failed record releases them. `accept` is checked against the sniffed type when the type has a
signature. A reached cap is `links.errors.drop-limit` and a full workspace `links.errors.drop-closed`, both without any
figure. Uploads are limited to 30 an hour per address and link, and fail closed without Redis.

The owner gets one `drop` notification per grant, not one per file. The audit actor of each `file.add` is `LINK`. An
upload never recorded is removed by the [orphan sweep](#orphan-sweep-storagesweep) like any other.

## Public surface (`/public`)

What a consumer's page calls from its own origin with a scoped token (`mintAccessToken`), as
`Authorization: Bearer stxt_…`. No cookie or session is read, and a scoped token opens nothing on `/graphql`,
`/media` or `/link-media`. Every request resolves the token again (binding, origin, mode, folder).

**`POST /public/graphql`** runs registered operations only: the body is `{ "id": "<name>", "variables": {…} }`, the
files of `operations/public/`. A `query`, or an unknown id, is 400 `public.errors.persisted-only`. The schema is
[`schema.public.graphql`](../schema.public.graphql) (`bun run schema:public:print`). A change to an operation's
arguments or selection keeps the old id working, or takes a new one: pages already loaded still send it.

| Id | Variables | Mode |
| --- | --- | --- |
| `widgetSession` | none | READ |
| `publicNodes` | `folderId?`, `sort?`, `first?` (50), `after?` | READ |
| `publicFolders` | `folderId?`, `first?` (50), `after?` | READ |
| `publicNodePath` | `nodeId?` | READ |
| `publicSearch` | `query`, `folderId?`, `first?` (20), `after?` | READ |
| `publicStorage` | none | READ |
| `publicAddFile` | `key`, `name`, `parentId?` | UPLOAD |
| `publicCreateFolder` | `name`, `parentId?` | UPLOAD |

**`/public/media/files`**: `GET /public/media/files/<key>[/<size>]`, with ranges, for a file of the token's folder
(404 otherwise); `PUT /public/media/files` (UPLOAD) with the raw body, `content-type` and `content-length` answers
`{ key, contentType, size }`, which `publicAddFile` records, once, with the same token.

**Limits.** The token's `accept`, `maxFiles` and `maxBytes` are checked at upload and claimed by one conditional
write in the transaction that records the file, so concurrent uploads cannot pass them and a failed record releases
them. `publicStorage` shows this usage only, never the workspace's quota. Requests are limited per client address and
per token (429, `retry-after`); without Redis every request is refused (503).

**CORS.** An allowed origin gets `Access-Control-Allow-Origin` with that origin and `Vary: Origin`, never `*` and no
credentials, on answers and refusals alike. A preflight carries no token, so it is answered for an origin listed by
an enabled client app (cached 10 s); the request itself is then checked against its own token's origin.

## Audit log

`src/core/audit` keeps an append-only log of the workspace's writes in the workspace's own database (`auditEvents`). The kernel's `Auditor` port (`ctx.audit.record(event)`, handed down by `createApp` from `src/config/wiring.ts`) is called by a resolver after the write committed; a failure to record is logged (`console.error`) and never undoes the write. Modules reach it through `@/core/audit` and declare `dependsOn: ["audit"]`.

- **Events**: `workspace.create`; `quota.exceeded` (`addFile` refused by the quota); `member.role-change` (`from`, `to`), `member.remove` (`accountId`, `role`, and `transferredTo`, the receiver's account, when `transferTo` was given), `member.leave` (`accountId`, `role`); `invitation.issue`, `invitation.resend`, `invitation.revoke`, `invitation.accept` (`role`; the target's name is the invitee's email); `team.create`, `team.rename` (`from`, `to`), `team.set-members` (`count`, `added`, `removed`), `team.delete`; `link.create`, `link.update`, `link.reissue`, `link.revoke` (the target is the node; never the token or the password); `node.folder-create` (`parentId`), `node.rename` (`from`, `to`), `node.move` (`from`, `to`), `node.copy` (`from` the source id, `parentId`), `file.add` (`parentId`, `mimeType`, `size`), `file.update` (`changed`: `tags`, `meta`, or both; never the values), `file.focal` (a move of a picture's focal point; the target only, never the coordinates); `node.trash`, `node.restore`, `node.purge`, `trash.empty`; `workspace.rename` (`from`, `to`); `workspace.picture` (`logo`, whether one is set, and `icon`, its name); `workspace.settings` (the values set). A role change to the same role and a refused write record nothing.
- **Shape**: `at`, `actor` (`type` MEMBER, CLIENT, TOKEN or LINK, `API_KEY` being deprecated and never written; `id`; `label`), `action`, `target` (`type`, `id`, `name`), `ipHash`, `meta` (strings, numbers and booleans). `meta` never holds a secret: an invitation code, a password or a token is not recorded, and a key whose name looks like one is dropped.
- **`ipHash`** is the HMAC-SHA256 (hex) of the client address under `AUDIT_IP_KEY`, never the address. The same address gives the same hash, so events can be correlated; rotating the key breaks the correlation with older events. `AUDIT_IP_KEY` is required in production (32 characters or more) and has a development default.
- **Retention**: a TTL index removes an event after 365 days. Indexes: `at`, `target.id` + `at`, `actor.id` + `at`.
- **Reading**: `auditEvents(filter, first, after)`, newest first, 1 to 100 per page (50 by default), with a `filter` on `actorId`, `action`, `targetId` and a `from` (included) / `to` (excluded) period. It needs `audit:read` (OWNER through "holds all", ADMIN through `defaultGrants`); a MEMBER gets 403 `auth.errors.forbidden`. A cursor belongs to the filter it came from: with another filter it is 400 `validation.errors.invalid-cursor` (field `after`). The page has no total count.

## The proxy secret

`@softistx/alxia` 0.23's `requireProxySecret({ paths, secret })` refuses a request to a path that
does not carry the BFF's secret. storix-api has no BFF-only path: `/graphql` and `/media` are meant for consumer servers too, and
`/public/*` is reached by browsers of other origins. So `API_PROXY_SECRET`
only decides whether the forwarded client address is honoured (`src/http/client-ip.ts`), and
`requireProxySecret` stays unwired. A BFF-only path added later (for instance an internal
route) is the case to wire it for.
