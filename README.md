# storix-api

storix is the softistx file manager: a workspace's files in folders, shared with people, teams and links, searchable, versioned, and embeddable in other softistx products through a widget. This repository is the GraphQL API (Bun, alxia, graxia) and its queue worker.

The v1 plan is split into efforts E0 to E8, each a tracking issue with its slices as issues; `docs/roadmap.md` links them.

## Run it

```sh
bun install   # @softistx/* comes from npmjs, no token needed
cp .env.example .env
bun run dev                                  # starts the Docker services, then the API on :3000
bun run worker                               # second terminal: thumbnails and crops (no previews without it)
curl localhost:3000/health
```

`bun run services:down` stops the services. `docs/development.md` has the details.

## Deploy

`deploy/` holds the staging stack (api, worker, scheduled jobs, UI, MongoDB, Redis, SeaweedFS, optional backups). `bun deploy/deploy.ts --dry-run` prints the plan; `docs/deployment.md` is the runbook (first deploy, backups, restore drill, rollback).

## Scripts

| Script                 | Does                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `bun run dev`          | the Docker services (MongoDB replica set, Redis, Mailpit, SeaweedFS), then the API in watch mode       |
| `bun run start:worker` | the production worker (`dist/worker.js`), a required second process beside the API when previews are wanted |
| `bun run worker`       | the queue worker in watch mode (renditions: thumbnails, previews and crops); needs `REDIS_URL`, `S3_*` and `MONGO_URI`; `bun run dev` does not start it |
| `bun run verify`       | the green bar: generate, schema check, Biome, unawaited promises, context and dependency checks, `bun check`, tests, build |
| `bun run verify:pr`    | the same with only the specs a diff against `origin/develop` affects                                   |
| `bun run generate`     | scalars and validation SDL, then resolver types and Zod schemas into `src/generated/`                  |
| `bun run db:migrate`   | applies the pending core and workspace migrations (`--dry-run`, `--status`, `--rollback-to <id>`)      |
| `bun run db:sync`      | creates the indexes and validators of the core and identity collections (`--dry-run` to preview)      |
| `bun run workspace:quota` | sets a workspace's quota: `<slug> <bytes\|20GiB\|default>`                                       |
| `bun run quota:reconcile` | recounts every workspace's usage and fixes any drift                                                |
| `bun run provisioning:finish` | opens the workspaces a crash left in `provisioning` for over an hour |
| `bun run retention`    | purges trash older than `trashDays` and drops versions past `versionsMax` / `versionsDays` (workspace settings) |
| `bun run storage:sweep` | removes released blobs and unrecorded objects older than 75 minutes (one run at a time)              |
| `bun run schema:print` | writes `schema.graphql`, the committed contract a client generates its types from                    |

## Layout

| Path                            | Holds                                                               |
| ------------------------------- | ------------------------------------------------------------------- |
| `src/core/`                     | the kernel: `workspaces`, `members`, `invitations`, `audit`, `access`, `identity`, `translations`, `storage`, `system` |
| `src/core/storage/`             | `/media`: `@softistx/alxia-media` over one private S3 bucket (`files`, `avatars`, `logos` kinds) |
| `src/modules/teams/`            | a workspace's teams                                                  |
| `src/modules/nodes/`            | the folder tree: each member's root, create, rename, move, `node` and `nodes` (filter, sort, cursor) |
| `src/modules/files/`            | files: `addFile`, `copyNodes`, `updateFile`, `setFocalPoint`, `setStarred`, `openFile` (`blobs`, `stars`, `recents`) |
| `src/worker.ts`, `src/workers/`, `src/queues/` | the worker entry (`dist/worker.js`), its handlers and the queue definitions |
| `src/modules/registry.ts`       | the one list of modules                                             |
| `src/i18n/`                     | the error inventory (`defineCodes`, `ErrorCode`), `fail`, the i18n instance, the coverage check |
| `src/config/`                   | `env.ts` (read once at import), the MongoDB handle                  |
| `src/http/`                     | the base (request id, client address), the schema, the graxia plugins |
| `docker-compose.yml`, `docker/` | the development services                                            |
| `deploy/`                       | the staging stack, its deploy script, backups and restore (`docs/deployment.md`) |
| `CONTEXT.md`                    | the domain glossary and the error-code table                        |

Some runtime dependencies are declared ahead of the slices that import them; `mongodb` and `nodemailer` are peers of `@softistx/mongo` and `@softistx/mail-smtp` (which asks for `nodemailer` `>=7 <11`, `mongodb` `>=7 <8`), hence listed here.

## Accounts

People sign in at the shared identity provider (Clavix), never at this API: sign-up, passwords, second factors and
sessions are the provider's pages. The API is a resource server. A request sends an access token bound to the client's
key (DPoP, RFC 9449), `Authorization: DPoP <token>` plus a `DPoP` proof header made for that method and URL; a proof
serves once. Every request to `POST /graphql` also carries an `x-storix-client` header (any non-empty value, the
client's name); without it the refusal is 403 `auth.errors.client-header-required`.

- A request with no `Authorization` header is a guest.
- A credential that is presented and refused (bad, expired or unbound token, missing or reused proof, an account that
  is disabled) is 401 `auth.errors.unauthenticated`, never a guest.
- A token without the API's scope is 403 `identity.errors.scope-missing`. A verified address that belongs to an account
  linked to another user of the provider is 403 `identity.errors.account-conflict`.
- The provider, its key set or the replay store being down is 503 `identity.errors.unavailable`.

```graphql
# Who is calling; null for a guest
query { viewer { id email name locale emailVerified hasSecondFactor sessionConfirmedUntil } }
```

A sensitive operation (a role change, a member removal, issuing or revoking an invitation, creating, changing or
revoking a client app) needs a sign-in less than
10 minutes old at the provider (the token's `auth_time`); otherwise it is 403 `auth.errors.step-up-required`, and the
client sends the person to sign in again. `sessionConfirmedUntil` says until when the current sign-in counts.

The provider's deliveries arrive at `POST /webhooks/clavix`, and only drop the cached profile. The settings are the
seven `CLAVIX_*` variables of `.env.example`, required in production; see
[docs/development.md](docs/development.md#accounts).

### Rate limits

`createWorkspace` (`RATE_LIMIT_WORKSPACE_CREATE`, each one provisions a database) and the invitation code operations
`invitationPreview` and `acceptInvitation` (`RATE_LIMIT_INVITATION_CODE`) are limited per client address;
`issueInvitation` and `resendInvitation` (`RATE_LIMIT_INVITATION_SEND`, each one sends a mail) are limited per inviter
with `@softistx/redis`. Past the limit the refusal is 429 `auth.errors.rate-limited` and `extensions.retryAfter` says
when to retry. The limits are `<attempts>/<seconds>` in the environment:

| Variable                      | Default   |
| ----------------------------- | --------- |
| `RATE_LIMIT_WORKSPACE_CREATE` | `10/3600` |
| `RATE_LIMIT_INVITATION_SEND`  | `50/3600` |
| `RATE_LIMIT_INVITATION_CODE`  | `30/900`  |

They need `REDIS_URL` (required in production); without it nothing is limited. A Redis that does not answer lets the
request through (logged). The `/media` upload limit ([Files](#files)) is the exception: it fails closed.

## Workspaces

A workspace is the tenant: its files and teams live in a database of its own. Create one, then name it in the
`x-storix-workspace` header (its id or its slug) on every workspace operation. Both headers are needed on a
workspace call: `x-storix-client` (403 `auth.errors.client-header-required` without it) and `x-storix-workspace`
(400 `workspaces.errors.workspace-required` without it). A workspace you are not a member of, one that does not
exist and one not yet open are all 404 `workspaces.errors.not-found`.

```sh
TOKEN=<access token>
# Each call also needs its own DPoP proof, made by the client's OAuth library
PROOF=<DPoP proof for this request>
# Create a workspace (no workspace header yet): you become its OWNER
curl -s localhost:3000/graphql -H 'content-type: application/json' -H 'x-storix-client: my-app' \
  -H "Authorization: DPoP $TOKEN" -H "DPoP: $PROOF" \
  -d '{"query":"mutation { createWorkspace(input: { name: \"Acme\", slug: \"acme\" }) { id slug myRole } }"}'

# A workspace-scoped call: the members of "acme"
curl -s localhost:3000/graphql -H 'content-type: application/json' -H 'x-storix-client: my-app' \
  -H "Authorization: DPoP $TOKEN" -H "DPoP: $PROOF" -H 'x-storix-workspace: acme' \
  -d '{"query":"{ members { totalCount nodes { id email role } } }"}'
```

The detail is in
[docs/development.md](docs/development.md):

- members, roles and permissions: [Workspaces, members and roles](docs/development.md#workspaces-members-and-roles)
- inviting people: [Invitations](docs/development.md#invitations)
- groups of members: [Teams](docs/development.md#teams)
- folders: [Folders](docs/development.md#folders)
- the record of writes: [Audit log](docs/development.md#audit-log)

Settings that belong here: `MONGO_WORKSPACE_PREFIX` (default `storix_ws_`) prefixes each workspace's database;
`AUDIT_IP_KEY` (32 characters or more, required in production) keys the hash of client addresses in the audit log;
`TOTP_KEYS` is optional: it only opens the second-factor secrets the database still holds, for a rollback to the
embedded sign-in. See `.env.example`.

## Files

Files go through `/media`, plain HTTP beside `/graphql`, over one private S3 bucket. Send the access token, its DPoP proof and
`x-storix-workspace` (`/media` does not ask for `x-storix-client`). `PUT /media/<kind>` stores the raw body (send
`Content-Length`; `curl --data-binary` does) and answers its `key`; `GET /media/<kind>/<key>` streams it back.

```sh
TOKEN=<access token>
PROOF=<DPoP proof for this request>
# Upload: the key is yours to keep
curl -s -X PUT localhost:3000/media/files \
  -H "Authorization: DPoP $TOKEN" -H "DPoP: $PROOF" -H 'x-storix-workspace: acme' \
  -H 'Content-Type: text/plain' --data-binary @notes.txt
# {"key":"<key>","contentType":"text/plain","size":20}

# Download it (Range, ETag and If-None-Match are honoured: 206, 304, 416)
curl -s localhost:3000/media/files/<key> \
  -H "Authorization: DPoP $TOKEN" -H "DPoP: $PROOF" -H 'x-storix-workspace: acme'
```

| Kind      | Accepts                  | Limit   | Stored as                                  |
| --------- | ------------------------ | ------- | ------------------------------------------ |
| `files`   | any type                 | 95 MiB  | as sent; a type outside the inline-safe list is served as a download; JPEG, PNG, WebP and PDF also get `thumb` (320 px) and `preview` (1600 px) WebP renditions from the worker, and pictures four JPEG crops centred on the focal point (`square`, `portrait`, `story`, `landscape`) |
| `avatars` | JPEG, PNG and WebP       | 10 MiB  | only its 64 and 256 px squares (EXIF dropped) |
| `logos`   | JPEG, PNG and WebP       | 1 MiB   | as sent; a workspace's logo, outside the quota |

- **Storage settings**: `S3_BUCKET`, `S3_ACCESS_KEY` and `S3_SECRET_KEY` (and `S3_ENDPOINT`, `S3_REGION`), set together;
  `bun run services:up` starts SeaweedFS locally. Without the three, every `/media` route answers 503
  `storage.errors.unavailable`. See `.env.example`.
- **Upload limit**: 30 a minute, burst 60, per account and workspace, with `@softistx/redis`. Past it the refusal is 429
  `storage.errors.rate-limited` with a `Retry-After` header. It fails closed: when Redis does not answer, uploads are
  refused too, with the same 429 (retry after 5 seconds). Without `REDIS_URL` nothing is limited.
- **Keys**: an object belongs to the workspace named by `x-storix-workspace`; a key of another workspace is 404
  `storage.errors.not-found`. A logo is the exception on reads: any member of the workspace that shows it reads it,
  whatever workspace the request names. Only OWNER and ADMIN upload one, then set it with `updateWorkspace`.

### Record an upload and list a folder

An upload is not a file until it is recorded: `addFile` takes the `key` that `PUT /media/files` answered, a name and a
folder of your tree. The type and the size come from the storage, never from the input. `onConflict` is `REFUSE` (the
default, `nodes.errors.name-taken`) or `KEEP_BOTH` (`report (1).pdf`). A key of another workspace or kind, a key
already recorded, a malformed one or one never uploaded is `files.errors.key-unknown`.

```graphql
mutation { addFile(input: { key: "<key>", name: "notes.txt", parentId: "<folder id>", onConflict: KEEP_BOTH }) { id name size family } }
query { nodes(parentId: "<folder id>", filter: { families: [IMAGE], name: "png" }, sort: { by: SIZE, direction: DESC }, first: 50) {
  nodes { id type name ... on File { size mimeType } } pageInfo { endCursor hasNextPage } } }
```

`nodes` lists folders first, then the files sorted by `NAME`, `DATE`, `SIZE` or `KIND` (either direction); `after` takes the
last page's `endCursor` with the same folder, filter and sort. `node(id)` answers one folder or file. Once recorded, a
`files` object is readable at `/media/files/<key>` by its owner and by whoever holds a grant on the file or a folder
above it; an unrecorded one is 404.

### Storage quota

Each workspace has a quota (`quotaBytes`, 10 GiB by default) and counts what it stores in `usage`: `bytes` (each stored
object once, so a copy that shares a blob adds nothing), `files`, `versionBytes` (blobs held only by versions) and `trashBytes` (blobs held only by trashed nodes).
`PUT /media/files` is refused with 413 `quotas.errors.exceeded` before its body is read when the declared length does
not fit (a chunked body is checked at its worst case, 95 MiB), and `addFile` refuses atomically, leaving no object, node
or blob. The `storage` query (`workspace:read`) answers `quotaBytes`, `usedBytes`, `currentBytes`, `versionBytes`,
`trashBytes` and `files`.

```sh
bun run workspace:quota acme 20GiB     # set a quota (bytes, 20GiB, or "default")
bun run quota:reconcile                # recount every workspace and fix any drift
bun run retention                      # purge old trash and old file versions (workspace settings; defaults 30 days, max 20, 90 days); exits 1 when a workspace or an entry failed
bun run storage:sweep                  # remove released blobs and unrecorded objects older than 75 minutes
```

### Trash and restore

`trashNodes` moves a node and its whole subtree to the trash: they leave every list, read, search and `/media` read, and
their blobs count in `trashBytes`. `trash` lists the entries (latest first, paged). `restoreNodes` puts an entry back in
its old parent, or in the root when that parent is gone or trashed, and renames it `name (1)` when the name is taken; a
node that went to the trash with a folder is restored with that folder. `purgeNodes` and `emptyTrash` delete for good,
release the blobs (each version's too) and free the quota. All four need `nodes:manage` (`trash` needs `nodes:read`). The
retention job purges entries older than `trashDays` (30 by default). `Workspace.settings` (`trashDays`, `versionsMax`,
`versionsDays`, `linkMaxDays`, `linkPasswordRequired`) is read by members and changed by `updateWorkspaceSettings`
(`workspace:manage`, ADMIN and OWNER).

### File usages

A client app with `USAGES_WRITE` records where it uses a file with `setFileUsage` (its own `refType`, `refId`, a
`label` and a `url`; one record per file and reference, set again at will) and forgets it with `removeFileUsage`.
`File.usages`, `File.usageCount` and `usages` read them: a client sees its own, a person who reads the file sees those
of every app that is not revoked. While such a record exists, `trashNodes` refuses the file, or a folder holding it,
with `files.errors.in-use` unless `force: true`.

### Share links

`createShareLink(input)` makes a link of a folder or file the caller owns or edits, and answers its token once; the
server keeps only the token's hash. `updateShareLink` changes its expiry, password, download cap and label,
`reissueShareLink` replaces its token and `revokeShareLink` ends it. `Node.links` and `shareLinks` list them. A link
lasts 7 days unless asked, at most `linkMaxDays` (365), and needs a password when `linkPasswordRequired` is set.
Purging the node deletes its links, and a member who leaves takes the ones they made or reissued.

A visitor, without an account, reads a link with `shareLink(token)`, passes it with `openShareLink(token, password)` and
lists its folders with `linkNodes`, sending the grant in the `x-storix-link-grant` header. Files are read from
`/link-media/files/<key>[/<size>]` with the same header. Opening needs Redis. See
[docs/development.md](docs/development.md#share-links).

A folder's link of mode `DROP` receives files instead: the visitor cannot list or read the folder. The owner may set
`maxFiles`, `maxBytes` and `accept`, and reads `received`. With a grant, the visitor sends the bytes to
`PUT /link-media/files`, then records them with `addDroppedFile(token, key, name)`. See
[docs/development.md](docs/development.md#drop-links).

### Public surface

A consumer's page calls storix from its own origin with a scoped token its server minted
(`mintAccessToken`), as `Authorization: Bearer stxt_…`: registered operations at `POST /public/graphql`
(`{ "id": "publicNodes", "variables": {} }`) and file bytes at `/public/media/files`. See
[docs/development.md](docs/development.md#public-surface-public).

### Orphan sweep

Details: [docs/development.md](docs/development.md#orphan-sweep-storagesweep), failures: [docs/troubleshooting.md](docs/troubleshooting.md). Run one sweep at a time (for example `flock -n /tmp/storix-sweep.lock bun run storage:sweep` hourly from cron). The deploy stack's `jobs` service already does it.

Storage that nothing references is removed by `bun run storage:sweep` (the `sweep` job; the worker does not run it: the deploy stack's `jobs` service runs it hourly, elsewhere schedule it hourly yourself). Per active workspace it removes the blobs whose `refs` has been 0 for 24 hours (a grace period) with their object and sizes, and the objects of an upload that `addFile` never recorded once they are 75 minutes old. A recorded object is never removed, and usage is not touched (it counts only blobs with `refs` above 0, as `quota:reconcile` recounts). It needs the bucket (`S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`) and exits 1 when a workspace failed or an object could not be removed (the next run retries).

### Rename, move, copy, tags and metadata

`renameNode` and `moveNodes` work on files and folders alike (a name clash is `nodes.errors.name-taken`, in any case).
`copyNodes(ids, parentId)` copies files and folders: a copy shares its blob, so the bucket gets no new object and
`blobs.refs` goes up; a copied folder takes what is under it (up to 5,000 nodes, `files.errors.copy-too-large`), and a
taken name becomes `report (1).pdf`. `updateFile(id, input)` replaces a file's `tags` (trimmed, lower case, unique, at most
20 of 50 characters) and `meta` (a JSON object of at most 16 KiB); a field left out stays, and `version` makes the write
conditional (`nodes.errors.conflict`). A folder is `files.errors.not-a-file`. Every bulk takes 1 to 100 ids and is all or
nothing: one refused node leaves the tree and the counts as they were.

```graphql
mutation { copyNodes(ids: ["<file id>", "<folder id>"], parentId: "<folder id>") { id name } }
mutation { updateFile(id: "<file id>", input: { tags: ["invoice", "2026"], meta: { client: "acme" } }) { tags meta version } }
```

### Favourites and recent files

`setStarred(id, starred)` stars or unstars any node of your tree (a repeat changes nothing) and answers it; `starred(first,
after)` lists your favourites, the latest star first. `recentFiles(first, after)` lists the files you uploaded or opened,
the latest first, one entry per file, 200 kept per member, each as `{ node, openedAt }` (a `RecentPage`). `openFile(id)` is the "open": it notes the file as recent and
answers it. The three need `nodes:read` and see only your own tree; a trashed node leaves both lists and returns with its
restore. `Node.starred` tells whether you starred a node, so any listing shows the flag; `Storage.largestFiles(first)` (1 to 50, `workspace:read`) names the biggest live files you can read, so it can be shorter than `first`. Both lists are paged by cursor (`pageInfo.endCursor`); a cursor of the other list is
`validation.errors.invalid-cursor`.

```graphql
mutation { setStarred(id: "<node id>", starred: true) { id name } }
query { starred(first: 20) { nodes { id name } pageInfo { endCursor hasNextPage } } }
mutation { openFile(id: "<file id>") { id name } }
query { recentFiles(first: 20) { entries { node { id name starred } openedAt } pageInfo { endCursor } } }
query { storage { largestFiles(first: 10) { id name size } } }
```

The detail is in [Files storage](docs/development.md#files-storage-media); every `storage.errors.*` refusal is in
[docs/troubleshooting.md](docs/troubleshooting.md).

## Errors

Every refusal carries a stable code `<module>.errors.<slug>` (`defineCodes` in `src/i18n/`), raised with `fail(code, { params })`. Messages are ICU, in English and French, stored as `translations` rows (one per code and language) by migrations. `src/i18n/coverage.spec.ts` fails when a code has no message in both languages. When the server applies migrations, and what a pending or unknown one does, is in [docs/development.md](docs/development.md#boot-and-deploy); the messages the server prints when it refuses to start are in [docs/troubleshooting.md](docs/troubleshooting.md).

### `errorCatalogue`

The public `Query.errorCatalogue(language)` serves every code's message in one language, for a client that words refusals itself. `language` defaults to the request's language (`Accept-Language`, then `?lang=`, then the `language` cookie, falling back to English); a code with no text in the language comes in English.

```graphql
query {
  errorCatalogue(language: fr) {
    language
    version
    messages {
      code
      message
    }
  }
}
```

```json
{
  "data": {
    "errorCatalogue": {
      "language": "fr",
      "version": "9f2c4a1e07b3d5c89f2c4a1e07b3d5c8",
      "messages": [
        { "code": "auth.errors.forbidden", "message": "Vous n’avez pas le droit de faire cela." },
        {
          "code": "auth.errors.rate-limited",
          "message": "Trop de tentatives. Réessayez dans {minutes, plural, one {# minute} other {# minutes}}."
        }
      ]
    }
  }
}
```

`message` is the uninterpolated ICU text; the client fills it with the refusal's `extensions.params`. `version` changes whenever a text of the language, or of English which fills it, changes (a deploy that adds or rewords one) and is the same after a restart. A client keeps the catalogue per language and asks for `version` alone (it reads no message) to know whether its copy is current, then re-reads `messages` only when it differs.

### Invalid input

An input refused as a whole is one error, `validation.errors.invalid-input` (HTTP 400), listing every refused field in `extensions.fields`. `path` is relative to the input, `code` is an error code, `params` holds the values its message interpolates (when it has any):

```json
{
  "errors": [
    {
      "message": "Some fields are not valid.",
      "path": ["createFolder"],
      "extensions": {
        "code": "validation.errors.invalid-input",
        "fields": [
          {
            "path": "name",
            "code": "validation.errors.too-long",
            "message": "This value is too long.",
            "params": { "max": 100 }
          },
          {
            "path": "color",
            "code": "validation.errors.invalid",
            "message": "This value is not valid."
          }
        ]
      }
    }
  ]
}
```

The refusals of a schema `@constraint` arrive in this same shape: the plugin in `src/http/api-errors.ts` converts them with `invalidInputOf` of `@softistx/graphql-validation`, which maps each argument to its code and params (`minLength` is `too-short` with `params.min`, `maxLength` `too-long` with `params.max`, `min`/`max` `out-of-range`, and so on); the `@softistx/graphql-validation` guide `docs/guide/invalid-input.md` has the full table.

### Thumbnails and previews (the worker)

`addFile` of a JPEG, PNG, WebP or PDF records the file as `PROCESSING` and enqueues a `renditions` job (`@softistx/redis`
queue, one job per file). The worker (`bun run worker`, `dist/worker.js` in production, a second process beside the API)
renders `thumb` (320 px) and `preview` (1600 px) WebP images with `@softistx/image` (page 1 for a PDF), stores them next to
the original and sets the file `READY`; they are served at `GET /media/files/<key>/thumb` and `/preview` (404 before
then). A picture that cannot be decoded ends `FAILED` after at most 4 attempts (at once for a corrupt file): only the
previews failed, the original stays downloadable. Other types stay `READY` with no previews, and so does every file when
`REDIS_URL` is unset (no worker, no previews).

### Focal point and crops

A JPEG, PNG or WebP picture also gets four crops, JPEG at quality 85, written at most at these sizes and never enlarged:
`square` (1:1, 1080 x 1080), `portrait` (4:5, 1080 x 1350), `story` (9:16, 1080 x 1920) and `landscape` (16:9, 1920 x 1080), the
the common social-media ratios. Each is the largest box of its ratio, centred on the file's focal point (the centre of the picture
until one is set) and held inside the picture near an edge. A PDF has `thumb` and `preview` only.

```graphql
mutation { setFocalPoint(id: "<file id>", focalPoint: { x: 0.2, y: 0.4 }) { status cropsStatus focalPoint { x y } } }
query { node(id: "<file id>") { ... on File { renditions { preset size mimeType } rendition(preset: SQUARE) { size } } } }
```

`setFocalPoint(id, focalPoint)` (needs `nodes:manage`) takes `x` and `y` as fractions of the picture from its top left corner, 0
to 1 (`focalPoint: null` puts it back at the centre). A coordinate outside 0 to 1 is `files.errors.invalid-focal` (400, field
`focalPoint`), a folder `files.errors.not-a-file`, any file that is not a JPEG, PNG or WebP picture
`files.errors.not-renderable` (400, field `id`). The point is written to the file and to its copies in the same tree (same owner); a copy another member holds keeps its own point. A `READY` file stays `READY` and its `cropsStatus` goes `PROCESSING` while a `renditions` job (`crops: true`) redoes the
four crops from the stored original, then `READY` (or `FAILED` when only they failed, the original stays readable); a file that is not `READY` goes `PROCESSING` and gets the full job. Without
`REDIS_URL` the point is recorded and the crops stay as they were. The
move is audited as `file.focal` (the target only, never the coordinates).

`File.focalPoint` is the point (null for the centre). `File.renditions` lists what is stored and served now: all six sizes of
a `READY` picture, `THUMB` and `PREVIEW` of a `READY` PDF, and nothing while the file is `PROCESSING` or `FAILED`;
`rendition(preset)` is one of them or null. `size` is the name in the URL.

`THUMB` and `PREVIEW` are served at `GET /media/files/<key>/<size>`, under `File.key`. The four crops are served at
`GET /media/files/<cropsKey>/<size>`, under `File.cropsKey`: a key made for the focal point they were cut for, so two copies of
one blob at different points never overwrite each other's crops, and copies at the same point share one set. For a picture at
the centre, `cropsKey` equals `key`. `cropsKey` names the last crops that settled `READY` for the file's point: after a move it
keeps naming the previous crops, which keep serving while the new ones are made, then it switches (and the crops no copy uses
any more are deleted). A client builds the four crop URLs from `cropsKey`, never from `key`. Access is the file's: the read
check maps a crops key back to its blob. The kind is `private, no-cache`, and the key changes with the point, so a client
that holds a crop never sees pixels of another point under the same URL.
