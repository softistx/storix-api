# Deployment

The staging stack of storix-api, after pulsarix-api's `deploy/`. Everything lives in `deploy/` plus the `Dockerfile` at the root. Images are built on the host from the checkouts (no registry). `bun deploy/deploy.ts` is the one entry point; it never touches DNS.

## What runs

| Service                | Image                         | Role                                                                                                                                                      |
| ---------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mongo`                | `mongo:8.3`, by digest         | one-node replica set, auth on (keyfile from `MONGO_KEYFILE`)                                                                                              |
| `mongo-init`           | `mongo:8.3`, by digest         | one-shot: the app user, and the backup user when `MONGO_BACKUP_PASSWORD` is set (re-applied on every `up`)                                                |
| `redis`                | `redis:8.12`, pinned by digest | password, append-only. **Required**: rate limits, the renditions and mails queues, tokens                                                                 |
| `seaweedfs`, `s3-init` | SeaweedFS and `mc`, by digest | the S3 store of the files: master, volume server and S3 gateway in one process; `s3-init` creates the private bucket                                      |
| `api`                  | root `Dockerfile`             | the GraphQL API and the `/media` routes, port 3000, on the stack network and on `proxy`                                                                   |
| `worker`               | the API's image               | `dist/worker.js`: the renditions (thumbnails, previews) and the notification mails                                                                        |
| `jobs`                 | the API's image               | `deploy/jobs/jobs-loop`: storage sweep and retention hourly, quota reconcile nightly (none of them is scheduled by the worker yet)                        |
| `migrate`              | the API's image               | profile `ops`, one-shot run by `deploy.ts` before the api and the worker roll: `db:sync`, then `db:migrate`                                               |
| `backup`               | `deploy/backup/Dockerfile`    | profile `backup`, started with `--backup`: nightly `mongodump --oplog`, offsite copy, files mirror                                                        |
| `ui`                   | `../../storix-ui`             | profile `ui`, started with `--ui`; serves the widget's `dist` (see "The widget bundle")                                                                   |

No service publishes a port. Two networks: `internal`, private to the stack, holds every service; the external `proxy` network (nxgt-docker creates it) holds only `api` and `ui` as well, so Traefik reaches them by container name. `mongo`, `redis`, `seaweedfs`, the worker, the jobs and `backup` are on `internal` only. In development (`docker-compose.yml`) the published ports are bound to `127.0.0.1`.

Every container is capped (`deploy.resources.limits`: mongo and api 1 cpu / 1G, ui, seaweedfs, worker, jobs, migrate and backup 0.5 / 512M, redis 0.25 / 256M, one-shots 0.25 / 256M). Healthchecks run every 30 s or more (a bash TCP probe for mongo, `redis-cli ping`, a bash HTTP probe for the api, `wget` for seaweedfs and the ui, the loop's heartbeat for the jobs), never `mongosh` or `bun -e`. The worker has none: it serves nothing, and `restart: unless-stopped` brings it back. Images are pinned: mongo, Redis, SeaweedFS and the bucket client by digest, like `docker-compose.yml`.

## Routing and the client address

One public hostname, `UI_HOSTNAME` (`storix.softistx.com`). Traffic comes visitor, Cloudflare (tunnel), cloudflared, Traefik, app. The proxied `*.softistx.com` wildcard already covers the name: **never add a DNS record**. The API's router takes `Host(UI_HOSTNAME) && PathPrefix(/public/)` (priority 100: the public share links); the UI's router takes the rest. `/graphql` and `/media` have no router: the UI's server calls them by container name.

`TRUSTED_PROXIES=172.16.0.0/12` (the docker range) makes the API read the client address from `X-Forwarded-For` past Traefik only. It is required in production (the API refuses to start without it). A range or addresses only: a hop count stops the API at startup. Never the `cloudflare` keyword, `X-Real-Ip` or `CF-Connecting-IP`.

`API_PROXY_SECRET` (required, `openssl rand -hex 32`, at least 32 characters) is set on both `ui` and `api` from the same variable. The UI sends it as `x-storix-proxy-secret`; for `/graphql` and the media routes the API honours the forwarded client address only on a request that carries it. `/public/` is exempt (browsers reach it through Traefik, which cannot add the secret) and keeps `TRUSTED_PROXIES` alone.

## The API image

Bun 1.5.0 (the version CI uses), `oven/bun:1.5.0-slim`, linux x64 and arm64. The image holds `dist/` only: `bun run build` bundles `dist/server.js`, `dist/worker.js` and the operational scripts (`dist/scripts/db-sync.js`, `db-migrate.js`, `storage-sweep.js`, `retention.js`, `quota-reconcile.js`), so the stack runs them with `bun --no-install dist/scripts/<name>.js`, with no TypeScript and no `node_modules`. The api, worker, jobs and migrate services all use this one image.

## Migrations

`db:sync` then `db:migrate` are the deployment step (see [development.md](development.md#boot-and-deploy)): in production the server refuses to start while a migration is pending. `deploy.ts` runs the `migrate` one-shot after the build and before `up`, against the running data services, with the new image. A failure stops the deploy with the old containers still up. `db:migrate` also migrates every workspace database, so a workspace that predates a migration is brought up to date by the deploy. The API runs with `MONGO_AUTO_SYNC=true`, so a new workspace database gets its validators and indexes on creation: the app user holds `readWriteAnyDatabase` and `dbAdminAnyDatabase` (the backup user holds `backup` only).

## Scheduled scripts

The worker runs the renditions and mails queues; nothing in-process schedules the three maintenance scripts, so the `jobs` service does (`deploy/jobs/jobs-loop`, mounted read only into the API's image):

- `storage-sweep`, every `JOBS_SWEEP_EVERY` seconds (3600): removes the blobs nothing references and the objects of an unrecorded upload;
- `retention`, every `JOBS_RETENTION_EVERY` (3600): purges the trash and the file versions past their limits;
- `quota-reconcile`, every `JOBS_RECONCILE_EVERY` (86400): recounts each workspace's usage.

One job at a time, and each new `jobs` container runs all three once at start (the quota reconcile is idempotent). Keep one `jobs` container per stack. A job that fails is logged and tried again at its next due time; the others still run. The sweep also holds its own per-workspace lock. The loop stamps `/tmp/jobs-alive` every tick and the healthcheck turns unhealthy after ten minutes without one. When the worker takes these schedules over, the `jobs` service is removed.

## The widget bundle

storix-widget builds `dist/` (`loader.js`, a hashed bundle, `manifest.json`); storix-ui serves them. The compose file sets `WIDGET_DIST_DIR=/widget` on `ui` and bind-mounts the built `dist` there, read only, from `WIDGET_DIST` (default `../../storix-widget/dist`, relative to `deploy/`). Build the widget on the host before `up --ui` (`bun run build` in `storix-widget`); a missing folder fails `up` (the mount never creates it empty). storix-ui must read `WIDGET_DIST_DIR` for this to serve anything (it has no such route yet).

## Pulsarix widget environment

The `ui` service loads `deploy/pulsarix.env` through `env_file` (`required: false`, so the UI starts with no widget when the file is absent). The pulsarix session provisions this file on the host. It is mode 0600 and is never committed (it is git-ignored). It holds two variables: `PULSARIX_PROJECT_KEY` and `PULSARIX_IDENTITY_SECRET`. The compose file sets `PULSARIX_API_BASE` (`https://pulsarix.softistx.com`) itself. Never paste the values into the repository, a PR or a log.

## First deploy

```sh
cp deploy/.env.example deploy/.env && chmod 600 deploy/.env   # fill every CHANGE_ME
export NPM_SOFTISTX_READ_TOKEN=...                            # or the token file deploy.ts reads
bun deploy/deploy.ts --dry-run          # the plan, and what the env file still lacks
bun deploy/deploy.ts
```

One deploy at a time on the host: a real run re-runs itself under `flock -w 900 /var/lock/softistx-deploy.lock`, the lock every app's deploy takes, so a second one waits up to 15 minutes (skipped where `flock` is missing). `--dry-run` pulls, builds and starts nothing and opens no connection; it exits 1 when the env file has problems, so it is also the preflight. Flags: `--env`, `--prefix` (a second stack), `--no-pull`, `--ui`, `--backup`, `--timeout`. A rerun with nothing changed recreates nothing.

The steps: check the env file (mode 600, complete), the identity provider's settings and secret files (below) and, with `MAIL_TRANSPORT=api`, the mail key file (mode 600, owner uid 1000), check the external `proxy` and `bumail-internal` networks, `git pull --ff-only`, `build`, `migrate`, `up -d --wait`, `ps`. Once the stack is healthy, `deploy.ts` runs `docker image prune -f`, removes this app's previous image tags (never another product's, never one in use) and runs `docker builder prune -f --filter until=24h`. It never runs `system prune -a` and never touches a volume.

Check: `docker compose -f deploy/docker-compose.yaml --env-file deploy/.env ps` shows every service healthy; `GET /ready` answers 200 inside the API container. There is no bootstrap script: a person signs up, then creates a workspace (`createWorkspace`).

## Identity provider

The stack carries the settings of the identity provider (Clavix). They are all set or all absent. **Set none of them until the cut-over**: without them nothing of the provider is wired (empty values, `/dev/null` for the four secrets) and no secret file is needed. Today's sign-in stays the API's own; with the settings set, two things change:

- an invitation first creates the invitee at the provider: if the provider or the machine client fails, the invitation is refused (`503`) and nothing is stored or mailed;
- the UI serves `/auth/clavix`, its callback and `/webhooks/clavix` (no page links to them, and the API has no webhook route yet).

**Secret files**, one line each, in a host folder named by `CLAVIX_SECRETS_DIR` (an absolute path), mode 400, owned by uid 1000 (both images run as `bun`):

| File | Mounted in | Holds |
|---|---|---|
| `storix-client-secret` | `ui` | the web client's secret |
| `storix-session-secret` | `ui` | the key sealing the UI's cookie, 32 characters or more (`openssl rand -hex 32`) |
| `storix-webhook-secret` | `api`, `worker`, `jobs`, `migrate` | the webhook signing secret |
| `storix-machine-client-secret` | `api`, `worker`, `jobs`, `migrate` | the machine client's secret |

**Lines to add to `deploy/.env` at the cut-over** (with your folder):

```sh
CLAVIX_ISSUER=https://storix.clavixid.com
CLAVIX_AUDIENCE=https://storix.softistx.com/
CLAVIX_SCOPE=storix:api
CLAVIX_CLIENT_ID=storix
CLAVIX_MACHINE_CLIENT_ID=storix-machine
CLAVIX_SECRETS_DIR=/home/<user>/.config/secrets/storix-clavix
```

The audience keeps its trailing slash. The compose file derives the rest from `UI_HOSTNAME` and `STACK_PREFIX`: `CLAVIX_API_ORIGIN`, `CLAVIX_REDIRECT_URI`, `API_PUBLIC_URL` and the internal `API_URL`.

Before anything is built, `deploy.ts` (and `--dry-run`) accepts no setting at all, refuses a partial set with the missing names, and refuses a secret file that is missing, empty, not owned by uid 1000 or readable by group or others (and a session secret under 32 bytes). It reads file metadata only. Once set, all four files are required, with or without `--ui`. The migration that links existing accounts to the provider (`clavix-links-backfill`) is not registered yet: it comes with the sign-in switch.

## Mail

`MAIL_TRANSPORT` picks how mail leaves, from the `api` and the `worker` (the worker sends every queued notification mail):

- **`smtp`** (the default when unset, so a deploy changes nothing until the key exists): bumail's SMTP submission through `MAIL_URL` (required; `smtp://` or `smtps://`, the login percent-encoded). The key file is not looked at.
- **`api`**: bumail's Mail API (`@softistx/mail-bumail`). `bumail`, the first spelling of the setting, is a deprecated alias of `api`. Both services join bumail's external network `bumail-internal` and reach `http://bumail-app:8090/graphql` (`BUMAIL_URL`); the endpoint is private, never published.

`MAIL_FROM` (`no-reply@softistx.com`) must be on a domain verified with DKIM in the bumail Compte that issued the key (or the SMTP login).

**Moving to the API.** The service key (`bumail_...`, scope `mail:send`, restricted to the sender's domain, lifetime "Never") is one line in a file named by `MAIL_API_KEY_FILE` in `deploy/.env` (required with `api`; relative to deploy/, e.g. `./secrets/mail_api_key`, git-ignored). Compose mounts it read only in the `api` and the `worker` at `/run/secrets/mail_api_key` (with `smtp` it mounts `/dev/null` there) and the API reads it from `BUMAIL_API_KEY_FILE`; it is never an environment value or on a command line. The image runs as uid 1000 (`bun`), so the file is owned by 1000 with mode 600. One-time, on the host (writing from a prompt, then renaming over the file, so the key never shows in `ps` or the shell history):

```sh
mkdir -p deploy/secrets && chmod 700 deploy/secrets
(umask 077; read -rs -p 'Service key: ' k && printf '%s' "$k" > deploy/secrets/mail_api_key.new && mv -f deploy/secrets/mail_api_key.new deploy/secrets/mail_api_key; unset k)
docker run --rm -v "$PWD/deploy/secrets:/s" alpine chown 1000:1000 /s/mail_api_key   # the host user can no longer read it; that is expected
```

Then set `MAIL_TRANSPORT=api` and `MAIL_API_KEY_FILE=./secrets/mail_api_key` in `deploy/.env` and redeploy. Back to SMTP: `MAIL_TRANSPORT=smtp` (or unset) and `MAIL_URL`, redeploy. Mail sent over SMTP is not in bumail's send log. The backup alert (`BACKUP_ALERT_TO`) mails over SMTP only and so keeps needing `MAIL_URL` with either transport.

`deploy.ts` (and `--dry-run`) checks the key file only with `api`: `MAIL_API_KEY_FILE` set, the file existing with mode 600 (or 400) and owned by uid 1000 (the image's `bun` user), never its content. With `smtp` it checks `MAIL_URL` instead. Either way `bumail-internal` must exist. With `api`, the API and the worker refuse to start in production without a key that starts with `bumail_` (the refusal quotes no value), and probe it at boot with a send that sends nothing: a revoked or wrong key (`UNAUTHENTICATED`) stops the boot, other answers only warn. `db:sync`, `db:migrate` and the jobs never send, so they need no key. A key revoked or expired is the console's to say: sends fail, so rotate it (new key written by rename as above, redeploy, then revoke the old one).

A refused mail (`MailRefused`: unverified domain, suppressed address, ...) is final: the worker logs its code and drops the job, while a failure (`MailFailure`: outage, rate limit, quota) is retried by the queue. Every mail carries its notification id as `idempotencyKey`, so a retry never sends it twice.

## Sign-in cut-over

Before opening sign-in on the release that signs people in through Clavix:

1. `CLAVIX_ISSUER` and the other `CLAVIX_*` settings are set before `migrate` runs: `clavix-links-backfill` links every account to the subject of the same id. Where an imported user's subject differs, run `clavix-links:import` ([development.md](development.md)).
2. Check that every backfilled subject exists at the provider. Compare counts only: accounts of type `user`, links, and links whose subject the provider knows. Never write ids or addresses into a ticket or a log. A person whose link names a subject that does not exist is refused with `identity.errors.account-conflict`.
3. Check that the URL a DPoP proof names (`htu`) is the public URL of the API behind the proxy: one signed request through the public host answers 200. A mismatch refuses every request with 401.

### An account-conflict refusal

`identity.errors.account-conflict` (403) means a user of the provider verified the address of an account that is linked to another subject, and nothing proves the address was given up: the linked user is unknown to the provider, deleted, or shows the same or no verified address. Nothing was linked or created. The API logs the account id.

Removing that account's row in `clavixLinks` gives the account, with its files and memberships, to the new subject at their next sign-in. Do it only after confirming, outside this API, that both are the same person. When they are not, change the old account's address instead, so the newcomer gets an account of their own.

## Backups

The offsite backup is **opt-in**: the `backup` service is in the compose profile `backup`, so a plain deploy neither builds nor starts it and `BACKUP_S3_*` and `MONGO_BACKUP_PASSWORD` are not required (the deploy prints "backup off"). `bun deploy/deploy.ts --backup` requires the four `BACKUP_S3_*` settings and `MONGO_BACKUP_PASSWORD` (checked before anything is built). Until it is on there is no offsite copy and `restore.ts` and `restore-drill.ts` (which run inside the `backup` container) are unavailable.

When enabled, the service dumps the whole Mongo instance with its oplog (one consistent moment) every night at `BACKUP_HOUR` (UTC) to the `backup-data` volume, copies the dump and a mirror of the files bucket offsite, keeps `BACKUP_RETENTION_DAYS` days locally, and mails `BACKUP_ALERT_TO` when a run fails or none succeeded for 26 h. Its healthcheck turns unhealthy at 26 h. The offsite key writes and reads only: it cannot delete or create a bucket. The 14-day offsite retention is an expiry rule set once on the bucket.

### Offsite bucket, one-time setup

Create a private bucket at the provider, a key limited to it (read and write objects, list), and an expiry rule of 14 days. Put the endpoint, bucket and key in `deploy/.env` (`BACKUP_S3_*`), then deploy with `--backup`.

## Restore and drill

```sh
bun deploy/restore-drill.ts                      # proves the latest dump restores, into scratch databases
bun deploy/restore.ts --yes --confirm default    # DROPS and restores the collections the dump holds
```

The drill restores the latest dump into `drill_<timestamp>_*` databases, compares their collections with the ones the code defines (`src/modules/registry.ts`, plus janus's), prints PASS or FAIL and drops the scratch databases. It never touches live data. Run it after the first deploy and then monthly. `restore.ts` needs `--yes` and `--confirm <prefix|default>` naming the stack; stop `api`, `worker` and `jobs` first when writes may land meanwhile. Options: `--file`, `--from-prefix` (another stack's offsite folder), `--database`, `--media` (mirror the files bucket back). The Mongo users are not restored: `mongo-init` recreates them on `up`.

## Rollback

Undo the newer migrations first, with the image that is running, then go back to the old code. The old server would start on the migrated database (it only warns), but the deploy always runs `db:migrate`, and `db:migrate` refuses a recorded migration its build does not list (`is recorded as applied and is no longer in the list`), so the deploy stops at `migrate`.

1. Find the last id the good commit lists, once for the core database and once for the workspaces: compare `--status` with `src/**/migrations/` at that commit.
2. With the newer image still in place, preview, then undo each (a core id leaves the workspaces alone, and the reverse). Skip the one with nothing newer.

   ```sh
   MIGRATE="docker compose -f deploy/docker-compose.yaml --env-file deploy/.env --profile ops run --rm migrate bun --no-install dist/scripts/db-migrate.js"
   sh -c "$MIGRATE --status"
   sh -c "$MIGRATE --rollback-to <id> --dry-run"
   sh -c "$MIGRATE --rollback-to <id>"
   ```

3. `git checkout <good commit>` in the API checkout, then `bun deploy/deploy.ts --no-pull` (with the options of the last deploy, such as `--ui`).

A migration whose `down` does nothing (a normalisation of stored names) leaves its data as it is. A data rollback is a restore.
