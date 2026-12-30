# Deployment

The staging stack of storix-api. Everything lives in `deploy/` plus the `Dockerfile` at the root. Images are built on the host from the checkouts (no registry). `bun deploy/deploy.ts` is the one entry point; it never touches DNS.

## What runs

| Service                | Image                         | Role                                                                                                                                                      |
| ---------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mongo`                | `mongo:8.3`, by digest         | one-node replica set, auth on (keyfile from `MONGO_KEYFILE`)                                                                                              |
| `mongo-init`           | `mongo:8.3`, by digest         | one-shot: the app user, and the backup user when `MONGO_BACKUP_PASSWORD` is set (re-applied on every `up`)                                                |
| `redis`                | `redis:8.12`, pinned by digest | password, append-only. **Required**: rate limits, the renditions, extraction and mails queues, tokens                                                                 |
| `seaweedfs`, `s3-init` | SeaweedFS and `mc`, by digest | the S3 store of the files: master, volume server and S3 gateway in one process; `s3-init` creates the private bucket                                      |
| `api`                  | root `Dockerfile`             | the GraphQL API and the `/media` routes, port 3000, on the stack network and on `proxy`                                                                   |
| `worker`               | the API's image               | `dist/worker.js`: the renditions (thumbnails, previews), the text of files, the notices and their mails                                                                      |
| `jobs`                 | the API's image               | `deploy/jobs/jobs-loop`: storage sweep, retention and unfinished workspaces hourly, quota reconcile nightly (not scheduled by the worker)                  |
| `migrate`              | the API's image               | profile `ops`, one-shot run by `deploy.ts` before the api and the worker roll: `db:sync`, then `db:migrate`                                               |
| `backup`               | `deploy/backup/Dockerfile`    | profile `backup`, started with `--backup`: nightly `mongodump --oplog`, offsite copy, files mirror                                                        |
| `ui`                   | `../../storix-ui`             | profile `ui`, started with `--ui`; serves the widget's `dist` (see "The widget bundle")                                                                   |

No service publishes a port. Networks: `internal`, private to the stack, holds every service; the external `proxy` network (the host's reverse proxy stack creates it) holds only `api` and `ui` as well, so Traefik reaches them by container name. `api`, `worker` and `backup`, which send mail, also join bumail's external `bumail-internal` network; `api` and `worker` also join the external `scan-internal` network of the [antivirus](#antivirus). `mongo`, `redis`, `seaweedfs` and the jobs are on `internal` only. In development (`docker-compose.yml`) the published ports are bound to `127.0.0.1`.

Every container is capped (`deploy.resources.limits`: mongo and api 1 cpu / 1G, ui, seaweedfs, worker, jobs, migrate and backup 0.5 / 512M, redis 0.25 / 256M, one-shots 0.25 / 256M). Healthchecks run every 30 s or more (a bash TCP probe for mongo, `redis-cli ping`, a bash HTTP probe for the api, `wget` for seaweedfs and the ui, the loop's heartbeat for the jobs), never `mongosh` or `bun -e`. The worker has none: it serves nothing, and `restart: unless-stopped` brings it back. Images are pinned: mongo, Redis, SeaweedFS and the bucket client by digest, like `docker-compose.yml`.

## Routing and the client address

One public hostname, `UI_HOSTNAME` (`storix.softistx.com`). Traffic comes visitor, Cloudflare (tunnel), cloudflared, Traefik, app. The proxied `*.softistx.com` wildcard already covers the name: **never add a DNS record**. The API's router takes `Host(UI_HOSTNAME) && PathPrefix(/public/)` (priority 100: the public surface consumers' pages call with a scoped token); the UI's router takes the rest. `/graphql` and `/media` have no router: the UI's server calls them by container name.

`TRUSTED_PROXIES=172.16.0.0/12` (the docker range) makes the API read the client address from `X-Forwarded-For` past Traefik only. It is required in production (the API refuses to start without it). A range or addresses only: a hop count stops the API at startup. Never the `cloudflare` keyword, `X-Real-Ip` or `CF-Connecting-IP`.

`API_PROXY_SECRET` (required, `openssl rand -hex 32`, at least 32 characters) is set on both `ui` and `api` from the same variable. The UI sends it as `x-storix-proxy-secret`; for `/graphql` and the media routes the API honours the forwarded client address only on a request that carries it. `/public/` is exempt (browsers reach it through Traefik, which cannot add the secret) and keeps `TRUSTED_PROXIES` alone.

## The API image

Bun 1.5.0 (the version CI uses), `oven/bun:1.5.0-slim`, linux x64 and arm64. The image holds `dist/` only: `bun run build` bundles `dist/server.js`, `dist/worker.js` and the operational scripts (`dist/scripts/db-sync.js`, `db-migrate.js`, `storage-sweep.js`, `retention.js`, `quota-reconcile.js`, `provisioning-finish.js`, `local-backup.js`), so the stack runs them with `bun --no-install dist/scripts/<name>.js`, with no TypeScript and no `node_modules`. The api, worker, jobs, migrate and local-backup services all use this one image.

## Migrations

`db:sync` then `db:migrate` are the deployment step (see [development.md](development.md#boot-and-deploy)): in production the server refuses to start while a migration is pending. `deploy.ts` runs the `migrate` one-shot after the build and before `up`, against the running data services, with the new image. A failure stops the deploy with the old containers still up. `db:migrate` also migrates every workspace database, so a workspace that predates a migration is brought up to date by the deploy. The API runs with `MONGO_AUTO_SYNC=true`, so a new workspace database gets its validators and indexes on creation: the app user holds `readWriteAnyDatabase` and `dbAdminAnyDatabase` (the backup user holds `backup` only).

## Scheduled scripts

The worker runs the renditions, extraction and mails queues (the sweep also queues files whose text was never read, 200 per workspace and run); nothing in-process schedules the four maintenance scripts, so the `jobs` service does (`deploy/jobs/jobs-loop`, mounted read only into the API's image):

- `storage-sweep`, every `JOBS_SWEEP_EVERY` seconds (3600): removes the blobs nothing references and the objects of an unrecorded upload;
- `retention`, every `JOBS_RETENTION_EVERY` (3600): purges the trash and the file versions past their limits;
- `quota-reconcile`, every `JOBS_RECONCILE_EVERY` (86400): recounts each workspace's usage;
- `provisioning-finish`, every `JOBS_PROVISIONING_EVERY` (3600): opens the workspaces a crash left in `provisioning` for more than an hour (database synced, then marked `active`). It removes nothing.

The worker beats every 30 seconds while MongoDB and Redis answer (`/tmp/worker-alive`); its container turns unhealthy after 3 minutes without a beat, and `deploy.ts` waits for the first one.

One job at a time, and each new `jobs` container runs all four once at start (the quota reconcile is idempotent). Keep one `jobs` container per stack. A job that fails is logged and tried again at its next due time; the others still run. The sweep also holds its own per-workspace lock. The loop stamps `/tmp/jobs-alive` every tick and the healthcheck turns unhealthy after ten minutes without one. When the worker takes these schedules over, the `jobs` service is removed.

## The widget bundle

storix-widget builds `dist/` (`loader.js`, a hashed bundle, `manifest.json`); storix-ui serves them. The compose file sets `WIDGET_DIST_DIR=/widget` on `ui` and bind-mounts the built `dist` there, read only, from `WIDGET_DIST` (default `../../storix-widget/dist`, relative to `deploy/`). A missing folder fails `up` (the mount never creates it empty).

`bun deploy/deploy.ts --ui` builds the widget itself, in the sibling `storix-widget` checkout, under the same host lock:

1. Unless `--no-pull`, it runs `git pull --ff-only` there, with the other checkouts.
2. Before any image or migration, it runs `bun install --frozen-lockfile`, with the registry read token. A failed install stops the deploy: nothing is built on old `node_modules`.
3. After `migrate`, just before `up`, it copies the current `widget.*.js` and `chunk.*.js` aside into `deploy/.widget-files/` (git-ignored), and runs `bun run build`.
4. It then puts back in `dist` the files set aside that the new build does not have, and deletes from the folder those replaced more than 14 days ago (see "Earlier widget files").
5. After `up`, it recreates the `ui` container. The build deletes and recreates `dist`, so a container started before it keeps a mount of the deleted folder and answers 404 on `/widget/*`. This happens on every `--ui` deploy.

If the deploy stops after the build (a failed `up`), or the build itself fails, the running UI may answer 404 on `/widget/*`. Fix the cause and run the deploy again. By hand, after a `bun run build` of your own, recreate the container: `docker compose -f deploy/docker-compose.yaml --env-file deploy/.env --profile ui up -d --force-recreate --no-deps ui`.

With `WIDGET_DIST` set to another folder, the script builds nothing: you fill that folder, and you recreate the `ui` container when you replace it.

### Earlier widget files

The build deletes `dist`, but a host page may still hold the loader that names the previous bundle, and an open page may load one of its chunks later. So the hashed files of earlier builds stay beside the new ones for 14 days, counted from the deploy that replaced them, however old their build is. The new build's files always win, and `loader.js`, `manifest.json` and the other un-hashed files are never kept. A failed build loses nothing: the files wait in `deploy/.widget-files/` for the next deploy. A build run by hand skips all this and leaves only its own files; the next deploy puts back what the folder still holds.

## Feedback widget environment

The `ui` service loads `deploy/pulsarix.env` through `env_file` (`required: false`, so the UI starts with no widget when the file is absent). The operator provisions this file on the host. It is mode 0600 and is never committed (it is git-ignored). It holds two variables: `PULSARIX_PROJECT_KEY` and `PULSARIX_IDENTITY_SECRET`. The compose file sets `PULSARIX_API_BASE` (`https://pulsarix.softistx.com`) itself. Never paste the values into the repository, a PR or a log.

## First deploy

```sh
cp deploy/.env.example deploy/.env && chmod 600 deploy/.env   # fill every CHANGE_ME
export NPM_SOFTISTX_READ_TOKEN=...                            # or the token file deploy.ts reads
bun deploy/deploy.ts --dry-run          # the plan, and what the env file still lacks
bun deploy/deploy.ts
```

One deploy at a time on the host: a real run re-runs itself under `flock -w 900 /var/lock/softistx-deploy.lock`, the lock every app's deploy takes, so a second one waits up to 15 minutes (skipped where `flock` is missing). `--dry-run` pulls, builds and starts nothing and opens no connection; it exits 1 when the env file has problems, so it is also the preflight. Flags: `--env`, `--prefix` (a second stack), `--no-pull`, `--ui`, `--backup`, `--timeout`. A rerun with nothing changed recreates nothing, except the `ui` container with `--ui` (see "The widget bundle").

The steps: check the env file (mode 600, complete), the identity provider's settings and secret files (below) and, with `MAIL_TRANSPORT=api`, the mail key file (mode 600, owner uid 1000), check the external `proxy`, `bumail-internal` and `scan-internal` networks, `git pull --ff-only`, `build`, `migrate`, `up -d --wait`, `ps`. Once the stack is healthy, `deploy.ts` runs `docker image prune -f`, removes this app's previous image tags (never another product's, never one in use) and runs `docker builder prune -f --filter until=24h`. It never runs `system prune -a` and never touches a volume.

Check: `docker compose -f deploy/docker-compose.yaml --env-file deploy/.env ps` shows every service healthy; `GET /ready` answers 200 inside the API container. There is no bootstrap script: a person signs in through the identity provider, then creates a workspace (`createWorkspace`).

## Identity provider

The API signs people in through the identity provider (Clavix) only. Its settings are all set or all absent, and **from this release they are required in production**: without them `migrate`, `api`, `worker` and `jobs` refuse to start. Set them at the [cut-over](#sign-in-cut-over), not before. With them:

- an invitation first creates the invitee at the provider: if the provider or the machine client fails, the invitation is refused (`503`) and nothing is stored or mailed;
- the UI that goes with this release serves `/auth/clavix`, its callback and `/webhooks/clavix`;
- an account's address follows the verified one at the provider. Changes are throttled: after 5 address changes in a row (10 minutes, per account and per new address) the account keeps its address until the window ends. A change that fails is not tried again for 60 seconds.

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

Before anything is built, `deploy.ts` (and `--dry-run`) accepts no setting at all, refuses a partial set with the missing names, and refuses a secret file that is missing, empty, not owned by uid 1000 or readable by group or others (and a session secret under 32 bytes). It reads file metadata only. Once set, all four files are required, with or without `--ui`. The `2026-12-26-clavix-links-backfill` migration links existing accounts to the provider when `migrate` runs.

**Changing `CLAVIX_ISSUER` later needs a link migration first.** Links are looked up per issuer, so under a new value no account has one, and accounts would be matched by verified address again. Copy the `clavixLinks` rows to the new issuer before the API runs with it.

## Machine clients of consumers

A consumer's server calls this API as a machine client of the identity provider. At the provider (the same tenant as `CLAVIX_ISSUER`):

1. define the scope `storix:integration` on the resource whose audience is `CLAVIX_AUDIENCE`;
2. register a confidential client for the consumer, grant `client_credentials`, DPoP required, with `storix:integration` as its only scope on that resource;
3. hand the consumer its client id and secret. storix never receives the secret.

Then an OWNER or ADMIN of the workspace binds the client id with `createClientApp`. The consumer asks for a token for `CLAVIX_AUDIENCE` with that scope and sends, on each request, the token and a DPoP proof whose URL starts with `CLAVIX_API_ORIGIN`, with `x-storix-workspace` and, on `/graphql`, `x-storix-client`. `RATE_LIMIT_CLIENT_REQUEST` (`600/60` by default) counts per client. No new `CLAVIX_*` setting is needed.

Scoped tokens (a binding with `TOKENS_MINT`) live in the Redis of `REDIS_URL`; no other setting is needed. While Redis is down, tokens cannot be minted or used (503 `tokens.errors.unavailable`), and disabling or revoking a client app still ends its tokens. A consumer's page calls `/public/graphql` and `/public/media` with the token (see [development.md](development.md#public-surface-public)); `RATE_LIMIT_PUBLIC_ADDRESS` (`600/60`) counts per client address, `RATE_LIMIT_PUBLIC_TOKEN` (`300/60`) per token.

## Mail

`MAIL_TRANSPORT` picks how mail leaves, from the `api` and the `worker` (the worker sends every notice mail):

- **`smtp`** (the default when unset, so a deploy changes nothing until the key exists): bumail's SMTP submission through `MAIL_URL` (required; `smtp://` or `smtps://`, the login percent-encoded). The key file is not looked at.
- **`api`**: bumail's Mail API (`@softistx/mail-bumail`). `bumail`, the first spelling of the setting, is a deprecated alias of `api`. Both services join bumail's external network `bumail-internal` and reach `http://bumail-app:8090/graphql` (`BUMAIL_URL`); the endpoint is private, never published.

`MAIL_FROM` (`no-reply@softistx.com`) must be on a domain verified with DKIM in the bumail Compte that issued the key (or the SMTP login).

**Moving to the API.** The service key (`bumail_...`, scope `mail:send`, restricted to the sender's domain, lifetime "Never") is one line in a file named by `MAIL_API_KEY_FILE` in `deploy/.env` (required with `api` or a backup alert; relative to deploy/, e.g. `./secrets/mail_api_key`, git-ignored). Compose mounts it read only in the `api`, the `worker` and the `backup` at `/run/secrets/mail_api_key` (`/dev/null` there when `MAIL_API_KEY_FILE` is unset) and the API reads it from `BUMAIL_API_KEY_FILE`; it is never an environment value or on a command line. The image runs as uid 1000 (`bun`), so the file is owned by 1000 with mode 600. One-time, on the host (writing from a prompt, then renaming over the file, so the key never shows in `ps` or the shell history):

```sh
mkdir -p deploy/secrets && chmod 700 deploy/secrets
(umask 077; read -rs -p 'Service key: ' k && printf '%s' "$k" > deploy/secrets/mail_api_key.new && mv -f deploy/secrets/mail_api_key.new deploy/secrets/mail_api_key; unset k)
docker run --rm -v "$PWD/deploy/secrets:/s" alpine chown 1000:1000 /s/mail_api_key   # the host user can no longer read it; that is expected
```

Then set `MAIL_TRANSPORT=api` and `MAIL_API_KEY_FILE=./secrets/mail_api_key` in `deploy/.env` and redeploy. Back to SMTP: `MAIL_TRANSPORT=smtp` (or unset) and `MAIL_URL`, redeploy. Mail sent over SMTP is not in bumail's send log. The backup alert (`BACKUP_ALERT_TO`) always goes through the Mail API, with either transport: see [Backup alert](#backup-alert).

`deploy.ts` (and `--dry-run`) checks the key file with `api`, and with `--backup` and a `BACKUP_ALERT_TO`: `MAIL_API_KEY_FILE` set, the file existing with mode 600 (or 400) and owned by uid 1000 (the image's `bun` user), never its content. With `smtp` it checks `MAIL_URL` instead. Either way `bumail-internal` must exist. With `api`, the API and the worker refuse to start in production without a key that starts with `bumail_` (the refusal quotes no value), and probe it at boot with a send that sends nothing: a revoked or wrong key (`UNAUTHENTICATED`) stops the boot, other answers only warn. `db:sync`, `db:migrate` and the jobs never send, so they need no key. A key revoked or expired is the console's to say: sends fail, so rotate it (new key written by rename as above, redeploy, then revoke the old one).

A refused mail (`MailRefused`: unverified domain, suppressed address, ...) is final and not retried, except a refusal of the key or of the sender's domain, which an operator can fix; an outage, rate limit or quota (`MailFailure`) is retried by the queue. Every notice mail carries an `idempotencyKey`, so a retry never sends it twice. The `worker` still drains the `mails` queue of mails queued by an earlier release.

## Antivirus

Every upload is scanned by a ClamAV daemon (`clamd`) that the host runs, not this stack. It is reached on the external docker network `scan-internal` as `clamav:3310`: `api` and `worker` join it, and the compose file sets `SCAN_HOST=clamav`. `deploy.ts` refuses to deploy while the network is missing, so the antivirus stack is started first.

- Without `SCAN_HOST` (development) nothing is scanned and nothing changes. `SCAN_PORT` defaults to 3310.
- While the daemon does not answer, a signed-in member's upload is accepted and stays readable by them alone until the worker has scanned it; a share link, a public token or a client app is refused (503). No health check asks the daemon.
- The worker retries a pending file with growing delays, and the storage sweep (hourly in the `jobs` service) queues again the ones left behind.
- Files stored before the antivirus are not scanned.
- A found threat is named in the audit log and the server log only. The stored object of a file found infected later is kept, unreadable, until its owner deletes it.

## AI tags and OCR

Off unless `AI_PROVIDER` is set, and then still off for each workspace until someone who manages it turns it on in its settings.

**What is sent, and when.** For a workspace that turned it on: the preview (never the original) of each JPEG, PNG or WebP picture, and the first 5 pages, drawn as pictures, of each PDF that holds no text. Nothing else: no file name, folder, person or id. Other files are never sent. One blob is read once; copies and versions share the answer. A new file is queued once its preview or its text extraction is done; older files are queued a few at a time by the storage sweep. Turning it off stops every further send, the jobs already queued included; what was stored stays.

**What is stored**, in the workspace's database: up to 12 tags, a description of at most 300 characters and the language (`fileInsights`), the text read (the file's text row, so content search finds it) and the month's count of files and tokens (`aiUsage`). The answer is treated as untrusted data.

**Cost.** Each workspace has a monthly number of files (500 by default, UTC calendar month). A file takes one call, plus one more if the answer has the wrong shape. Over the number, files wait for the next month.

| Variable | Meaning |
| -------- | ------- |
| `AI_PROVIDER` | `anthropic` or `ollama`; unset: no AI |
| `AI_MODEL` | required with a provider: a model that reads pictures and calls tools; no default |
| `OLLAMA_BASE_URL` | required with `ollama`; the server must be reachable from the `api`, `worker` and `jobs` services |
| `ANTHROPIC_KEY_PATH` | (`deploy/.env`) the host file of the Anthropic key, e.g. `./secrets/anthropic_api_key`, mounted read only as `ANTHROPIC_API_KEY_FILE` |

A provider set halfway stops the boot of the `api`, the `worker` and the sweep.

**Anthropic.** Write the key from a prompt, as for the [mail key](#mail):

```sh
mkdir -p deploy/secrets && chmod 700 deploy/secrets
(umask 077; read -rs -p 'API key: ' k && printf '%s' "$k" > deploy/secrets/anthropic_api_key.new && mv -f deploy/secrets/anthropic_api_key.new deploy/secrets/anthropic_api_key; unset k)
docker run --rm -v "$PWD/deploy/secrets:/s" alpine chown 1000:1000 /s/anthropic_api_key
```

Then set `AI_PROVIDER=anthropic`, `AI_MODEL` and `ANTHROPIC_KEY_PATH=./secrets/anthropic_api_key` in `deploy/.env` and redeploy.

**Ollama** keeps the pictures on your own network: set `AI_PROVIDER=ollama`, `AI_MODEL` (a vision model that supports tools) and `OLLAMA_BASE_URL`, and redeploy.

To turn AI off for the whole instance, unset `AI_PROVIDER` and redeploy.

## Web Push

Optional. With a VAPID key pair the API sends notices to the browsers a person subscribed; without one `subscribePush` answers `push-unavailable`, `notificationPreferences` says push is not available, and everything else (in-app notices, mail) works. The API and the worker boot either way.

The pair is one file, named by `VAPID_KEYS_FILE` in `deploy/.env` (relative to deploy/, e.g. `./secrets/vapid_keys.json`, git-ignored), mode 600, owned by uid 1000. Compose mounts it read only in the `api` and the `worker` at `/run/secrets/vapid_keys`; unset, or named but not on the host yet, `/dev/null` is mounted instead and `deploy.ts` says push is off. The keys are never an environment value or on a command line. One pair per environment.

One-time, on the host, after a first deploy has built the API image (`storix-api:local`, or `<prefix>-storix-api:local`). The command writes the file with mode 600, prints no private key and refuses to overwrite a file:

```sh
mkdir -p deploy/secrets && chmod 700 deploy/secrets
docker run --rm --user 0:0 -v "$PWD/deploy/secrets:/keys" storix-api:local bun --no-install dist/scripts/push-keys.js generate --file /keys/vapid_keys.json --subject mailto:ops@example.com
docker run --rm --user 0:0 -v "$PWD/deploy/secrets:/keys" storix-api:local chown 1000:1000 /keys/vapid_keys.json
```

The subject is a `mailto:` or `https:` address the push services may use to reach the operator. Then set `VAPID_KEYS_FILE=./secrets/vapid_keys.json` and redeploy. `deploy.ts` (and `--dry-run`) checks an existing file's mode and owner, never its content.

Keep the file with the other secrets: a browser's subscription is bound to the public key it was made with, so a lost file means every browser subscribes again. The same script rotates (`rotate`, the old keys stay) and drops old ones (`prune --keep <kid>`); redeploy after either.

## Sign-in cut-over

The UI is the gate: it is stopped first and served again only once the accounts are checked. The public host routes only `/public/` to the API, so nobody signs in while it is stopped. Webhooks arrive through the UI too and are not delivered meanwhile.

Before the day: the users are imported at the provider and its `mapping.jsonl` is at hand, the secret files are in place and the `CLAVIX_*` lines are ready for `deploy/.env` ([Identity provider](#identity-provider)).

```sh
COMPOSE="docker compose -f deploy/docker-compose.yaml --env-file deploy/.env"
RUN="$COMPOSE --profile ops run --rm migrate bun --no-install"
```

1. **Back up**, with the release that is running. With the offsite backup on: `$COMPOSE --profile backup exec backup backup-run` (not `deploy.ts --backup`, which deploys the new code). Without it, dump by hand; the password stays inside the container and off the command line:

   ```sh
   (umask 077; $COMPOSE exec -T mongo sh -c 'f=$(mktemp); printf "password: \"%s\"\n" "$MONGO_INITDB_ROOT_PASSWORD" > "$f"; mongodump --config "$f" --username root --authenticationDatabase admin --oplog --gzip --archive; s=$?; rm -f "$f"; exit $s' > before-cutover.archive.gz)
   ```

2. **Stop the UI**: `$COMPOSE --profile ui stop ui`.
3. Add the `CLAVIX_*` lines to `deploy/.env`, then deploy **without `--ui`**: `bun deploy/deploy.ts` (with `--backup` if the backup is on). `migrate` runs the backfill. Without `--ui` the `ui` profile is left out of `up`, so the stopped UI is not started.
4. **Import the mapping** (preview, then for real). The file must be readable by uid 1000. Exit 1 means a row was left unlinked:

   ```sh
   IMPORT="$COMPOSE --profile ops run --rm -v $PWD/mapping.jsonl:/import/mapping.jsonl:ro migrate bun --no-install dist/scripts/clavix-links-import.js --file /import/mapping.jsonl"
   $IMPORT --dry-run
   $IMPORT
   ```

   Then invite the pending invitees once: `$RUN dist/scripts/invitations-provision-pending.js`.
5. **Check**: `$RUN dist/scripts/clavix-links-check.js`. It only reads. It prints how many accounts there are and how many have a link whose subject the provider knows, lists the others by account id, and exits 1 when there is one (or when the provider cannot be asked).
6. **Serve the UI**: `bun deploy/deploy.ts --ui` (with `--backup` if it is on).
7. **Sign in through the UI** and open a page that reads from the API. If every request is refused with 401, the URL the DPoP proofs name (`htu`) is not the API's public URL (`CLAVIX_API_ORIGIN`).

### When the check exits 1

Keep the UI stopped until the check exits 0, or until each account it lists is one you chose to leave refused.

- `noLink`: the account has no link at all. Check that `CLAVIX_ISSUER` is the right one and that `$RUN dist/scripts/db-migrate.js --status` shows the backfill applied, then import the user at the provider and run the import with their row.
- `unknownSubject`: no linked subject exists at the provider. Import the user there, then run the import with the new mapping.
- A row the import skipped as `unverified` (an existing provider user whose address is not verified) is left without a link, so the check keeps exiting 1 while one such account remains. It stays refused until an operator links it by hand. No script does it. **Verify first that the person owns the account**, then, in `mongosh` on the core database (`storix_core`, or `MONGO_CORE_DATABASE`):

  ```js
  db.clavixLinks.insertOne({ issuer: "<CLAVIX_ISSUER>", subject: "<provider user id>", accountId: "<account id>", createdAt: new Date(), updatedAt: new Date() })
  ```

  `issuer` is `CLAVIX_ISSUER` exactly as configured, and `accountId` is the id the check lists.
- A row the import reports in `conflicts`: the subject is linked to another account, or another subject already took the account by its address (a row with `via: "address"`). Confirm who owns the account; if it is the imported user, remove that `via: "address"` row and run the import again.

To go back instead, see [Rollback](#rollback): undo the core migrations with the new image first, with `--rollback-to 2026-12-24-invitations-wrong-address-errors`, then deploy the old code (API and UI). The backfill's `down` does nothing: the links stay, and the old code does not read them.

### An account-conflict refusal

`identity.errors.account-conflict` (403) means a user of the provider verified the address of an account that is linked to another subject, and nothing proves the address was given up: the linked user is unknown to the provider, deleted, or shows the same or no verified address. Nothing was linked or created. The API logs the account id.

Removing the account's row in `clavixLinks` whose subject the provider does not know (an account may hold a row from the backfill and one from the import) gives the account, with its files and memberships, to the new subject at their next sign-in. Do it only after confirming, outside this API, that both are the same person. When they are not, leave the refusal in place.

## Backups

Two backups, independent of each other: the offsite one below, and the one [kept on the server](#backup-kept-on-the-server).

The offsite backup is **opt-in**: the `backup` service is in the compose profile `backup`, so a plain deploy neither builds nor starts it and `BACKUP_S3_*` and `MONGO_BACKUP_PASSWORD` are not required (the deploy prints "backup off"). `bun deploy/deploy.ts --backup` requires the four `BACKUP_S3_*` settings and `MONGO_BACKUP_PASSWORD` (checked before anything is built). Until it is on there is no offsite copy (the [backup kept on the server](#backup-kept-on-the-server) is not one) and `restore.ts` and `restore-drill.ts` (which run inside the `backup` container) are unavailable.

When enabled, the service dumps the whole Mongo instance with its oplog (one consistent moment) every night at `BACKUP_HOUR` (UTC) to the `backup-data` volume, copies the dump and a mirror of the files bucket offsite, keeps `BACKUP_RETENTION_DAYS` days locally, and mails `BACKUP_ALERT_TO` when a run fails or none succeeded for 26 h (see [Backup alert](#backup-alert)). Its healthcheck turns unhealthy at 26 h. The offsite key writes and reads only: it cannot delete or create a bucket. The 14-day offsite retention is an expiry rule set once on the bucket.

### Backup alert

`BACKUP_ALERT_TO` (one address; empty sends nothing) is mailed from `MAIL_FROM` by the `backup` container itself, through the bumail Mail API: it joins `bumail-internal`, mounts the service key and posts with `curl`, so an alert needs neither the API, Redis nor the worker to be up, and no SMTP. `deploy.ts --backup` refuses an alert recipient without the key file (`MAIL_API_KEY_FILE`, set up as in [Mail](#mail)), even with `MAIL_TRANSPORT=smtp`. A key rotated by rename is read after the next deploy recreates the container.

A send that may work later (bumail unreachable, a 5xx, a rate limit or a quota) is tried 3 times; a refusal (bad key, unverified domain) is not. A failed alert is logged in `docker logs <the backup container>` with bumail's error code, never the key, and `backup-alert` exits 1; a stale backup is then mailed again an hour later. To test the path after a deploy (sends a real mail):

```sh
docker exec <the backup container> backup-alert failed "test"
```

### Offsite bucket, one-time setup

Create a private bucket at the provider, a key limited to it (read and write objects, list), and an expiry rule of 14 days. Put the endpoint, bucket and key in `deploy/.env` (`BACKUP_S3_*`), then deploy with `--backup`.

## Backup kept on the server

The `local-backup` service is an encrypted backup kept on the machine that runs the stack. It needs no other provider. **It does not survive the loss of that server or of its disk**: that is what the offsite job above is for. It protects against a bad migration, a mistaken deletion or corrupted data.

One run backs up, one part at a time, so a part that fails does not stop the others:

- the core database (`MONGO_CORE_DATABASE`);
- every workspace's database: the prefix followed by a workspace id. Restored copies, drill databases and any other name are left out;
- the files bucket, with every version, rendition and crop it holds.

Each part is a full backup once a week and incremental in between, encrypted with a key of yours, and kept on the packages' default retention (the last 24 runs, then 14 daily, 8 weekly and 12 monthly backups) with a size cap of 1 GiB per database and 10 GiB for the files. A part does not start with less than 5 GiB free. Redis (queues, rate limits, tokens), the secret files and `deploy/.env` are not in it.

### One-time setup

Deploy first, so the image holds the job. Then make the key, on a machine with Bun:

```sh
bunx --package @softistx/mongo-backup@^0.8 nxgt-mongo-backup keygen local-backup.key
```

On the server, keep it in a folder of mode 0700, **outside the backups**, owned by uid 1000 (the image's user), the file 0600:

```sh
install -d -m 700 -o 1000 -g 1000 /path/to/keys
install -m 600 -o 1000 -g 1000 local-backup.key /path/to/keys/local-backup.key
```

Keep a copy of the key somewhere off the server, never beside a copy of the backups: without it they cannot be read, and with it anyone can read them. Then set in `deploy/.env`:

```sh
LOCAL_BACKUP_KEY_PATH=/path/to/keys/local-backup.key
# Optional: a folder of the server instead of the named volume. Mode 0700, owned by uid 1000.
# LOCAL_BACKUP_DIR=/path/to/backups
```

Without a key the stack starts as before and the job refuses to run.

### First run, drill and cron

From the repository's folder:

```sh
run="docker compose -f deploy/docker-compose.yaml --env-file deploy/.env --profile ops run --rm local-backup"
$run                                                      # backup
$run bun --no-install dist/scripts/local-backup.js drill  # read the newest backup of every part back
```

Each part prints one JSON line with `ok`. The exit code is 0 when every part is, 1 when one failed or the settings are wrong, 2 on a wrong command. The drill restores each database into a scratch database it drops, and the files into the container's `/tmp`; it never writes to live data, and it fails for a database that has no backup. Run it after the first backup and then monthly: it needs as much free disk as the files take.

Nothing schedules the job inside the stack. Add it to the server's crontab (times in UTC), with `flock -n` so that two runs never overlap, and watch its log or exit code: **it sends no alert**.

```cron
10 6 * * * cd /path/to/storix-api && flock -n /tmp/storix-local-backup.lock docker compose -f deploy/docker-compose.yaml --env-file deploy/.env --profile ops run --rm local-backup >>/path/to/local-backup.log 2>&1
```

### Restore

A restore never writes over anything: it refuses a database name that exists or that the application uses, a folder that is not empty, and a folder among the backups. `$run` is the command above; a last argument takes an older backup by its id.

```sh
$run bun --no-install dist/scripts/local-backup.js restore core core_restored
$run bun --no-install dist/scripts/local-backup.js restore workspace:<id> ws_restored
```

To put a restored database back into service, stop `api`, `worker` and `jobs`, then copy it over the live name with the database tools in the `mongo` container, as a user that may (the root user): `mongodump --archive --db=<restored>` piped into `mongorestore --archive --drop --nsFrom='<restored>.*' --nsTo='<live>.*'`. `--drop` replaces the live collections; take a backup first.

The files go into a folder you mount, writable by uid 1000 (a folder that does not exist yet inside it):

```sh
install -d -m 700 -o 1000 -g 1000 /path/to/restore
docker compose -f deploy/docker-compose.yaml --env-file deploy/.env --profile ops run --rm \
  -v /path/to/restore:/restore local-backup \
  bun --no-install dist/scripts/local-backup.js restore files /restore/files
```

Each object is a file named **its key followed by `.blob`** (a key such as `.../<uuid>` and its sizes `.../<uuid>/<size>` could not otherwise both be files). To put objects back, upload each under its key without that suffix. **The backup holds no content type**, and the API serves a file with the type stored on the object in the bucket, not with the one in the database: uploaded without one, a file is served as `application/octet-stream`, downloaded instead of shown. Set it when uploading: an original's is `mimeType` in the workspace database's `blobs` collection (matched by `key`); renditions and crops are `image/webp` or `image/jpeg`.

### Limits

- One server: losing it loses these backups.
- The files are not taken at the same instant as the databases: a file added or removed during a run can be in one and not the other.
- The backups of a deleted workspace stay in the backups folder and are no longer drilled or pruned: remove its folder by hand.
- A run that is killed leaves a lock that blocks its part for about ten minutes.

## Restore and drill

For the offsite backup.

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

   The dry run lists what it would undo under `pending`, not `reverted`.

3. `git checkout <good commit>` in the API checkout, then `bun deploy/deploy.ts --no-pull` (with the options of the last deploy, such as `--ui`).

A migration whose `down` does nothing (a normalisation of stored names) leaves its data as it is. A data rollback is a restore.

### Sign-in after going back behind the cut-over

The data is intact, but an account that has no password cannot use the old sign-in, which answers "wrong credentials". That is an account created through the provider, or an old account that had never proved its address and lost its password at its first sign-in through the provider. Its owner uses the old "forgotten password" flow. It was tried at API level on an account that never had a password: the mail arrives, a password is set, and the sign-in opens the same account id. The old UI's reset page was not exercised.
