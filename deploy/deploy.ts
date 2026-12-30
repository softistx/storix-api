#!/usr/bin/env bun
/**
 * Deploys the storix-api staging stack on this machine, by hand and
 * idempotently: git pull the checkout, build the images here (there is no
 * registry), `up --wait` until every service is healthy. A rerun with nothing
 * changed pulls nothing, rebuilds from cache and recreates no container; only
 * the health wait does work. The `migrate` one-shot (db:sync, then db:migrate
 * of the core and every workspace database) runs in the new image before the
 * API and the worker roll; a boot with a migration pending refuses to start.
 * One deploy at a time on the host: a real run takes the lock every app shares
 * (`flock -w 900 /var/lock/softistx-deploy.lock`) itself.
 *
 *   bun deploy/deploy.ts [--env deploy/.env] [--prefix staging]
 *                        [--no-pull] [--ui] [--backup]
 *                        [--timeout 300] [--dry-run]
 *
 *   --env      the stack's env file (default deploy/.env); it must exist and be
 *              mode 600, or the script refuses to run
 *   --prefix   STACK_PREFIX, overriding the file (a second stack)
 *   --no-pull  skip `git pull` (a checkout on a feature branch)
 *   --ui       also build and start storix-ui (compose profile `ui`), after
 *              building the widget it mounts (widget.ts)
 *   --backup   also build and start the offsite backup (compose profile `backup`)
 *              and require its BACKUP_S3_* settings; without it the backup is
 *              off and nothing about it is required
 *   --dry-run  print the plan and what the env file lacks, then stop: no git,
 *              no docker, no network, nothing written. Exit 1
 *              when the env file has problems, so it doubles as a preflight
 *
 * The backup service (nightly dump, offsite copy) is opt-in: with --backup its
 * BACKUP_S3_* settings are checked before anything is built; without it one
 * line says the backup is off. restore.ts and restore-drill.ts bring data back
 * and prove a dump restores.
 */

import { existsSync, statSync } from "node:fs";
import { $ } from "bun";
import { clavixProblems } from "./clavix";
import {
  API_ROOT,
  DEPLOY_DIR,
  ensureReadToken,
  fail,
  flagValue,
  loadStack,
  parseEnv,
  resolvePrefix,
  secretStat,
  uiContext,
  underHostLock,
} from "./lib";
import { mailKeyPath, mailProblems, needsMailKey } from "./mail";
import { BACKUP_OFF_LINE, deploySteps, envProblems, renderPlan } from "./plan";
import { pruneImages } from "./prune";
import { pushEnv, pushProblems } from "./push";
import { bunIn, recreateUi, widgetCheckout } from "./widget";
import { KEPT_DIR, restoreWidgetFiles, saveWidgetFiles } from "./widget-keep";

// The bumail service key file, found or not (its content is never read here).
function mailKeyFile(values: Record<string, string>, backup: boolean) {
  // Read by the api transport and by the backup alert: otherwise not looked at.
  const path = needsMailKey(values, backup)
    ? mailKeyPath(values, DEPLOY_DIR)
    : undefined;
  return path !== undefined && existsSync(path)
    ? (({ mode, uid }) => ({ exists: true, mode: mode & 0o777, uid }))(
        statSync(path),
      )
    : { exists: false, mode: 0 };
}

function settingProblems(values: Record<string, string>, backup: boolean) {
  return [
    ...envProblems(values, { backup }),
    ...mailProblems(values, mailKeyFile(values, backup), backup),
    ...clavixProblems(values, DEPLOY_DIR, secretStat),
    ...pushProblems(values, DEPLOY_DIR, secretStat),
  ];
}

const args = Bun.argv.slice(2);
const known = new Set([
  "--env",
  "--prefix",
  "--no-pull",
  "--ui",
  "--backup",
  "--timeout",
  "--dry-run",
]);
for (const a of args) {
  if (a.startsWith("--") && !known.has(a)) fail(`unknown flag ${a}`);
}

const timeout = flagValue(args, "--timeout") ?? "300";
if (!/^[1-9][0-9]*$/.test(timeout)) fail("--timeout is a number of seconds");
const options = {
  noPull: args.includes("--no-pull"),
  ui: args.includes("--ui"),
  backup: args.includes("--backup"),
  timeout,
};
const step = (name: string, detail = "") =>
  console.log(`  ${name.padEnd(9)} ${detail}`);

if (args.includes("--dry-run")) {
  // Local reads only: the env file, if there is one. Nothing is spawned.
  const envFile = flagValue(args, "--env") ?? `${DEPLOY_DIR}/.env`;
  const values = existsSync(envFile)
    ? parseEnv(await Bun.file(envFile).text())
    : {};
  let prefix: string;
  try {
    prefix = resolvePrefix(flagValue(args, "--prefix"), values["STACK_PREFIX"]);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  const namePrefix = prefix ? `${prefix}-` : "";
  const compose = `docker compose -f ${DEPLOY_DIR}/docker-compose.yaml --env-file ${envFile}`;
  console.log(
    `dry run: nothing is pulled, built, started or written (env file ${envFile}, stack ${prefix || "default"})`,
  );
  console.log(
    renderPlan(
      deploySteps({
        options,
        apiRoot: API_ROOT,
        uiRoot: uiContext(values),
        widgetRoot: widgetCheckout(values, DEPLOY_DIR),
        compose,
        namePrefix,
      }),
    ),
  );
  if (!options.backup) console.log(`\n${BACKUP_OFF_LINE}`);
  const problems = existsSync(envFile)
    ? settingProblems(values, options.backup)
    : [`${envFile} is missing: cp deploy/.env.example ${envFile}, fill it`];
  if (problems.length > 0) {
    console.log(`\nthe real run would stop on:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log("\nthe env file is complete; the real run would go ahead");
  process.exit(0);
}

// One deploy at a time on the host: a dry run (above) takes no lock.
await underHostLock();

// The images' `bun install` reads @softistx from npmjs with this token (a BuildKit
// secret of the compose file): set before loadStack copies the environment.
ensureReadToken();
const stack = await loadStack(args);

const problems = settingProblems(stack.values, options.backup);
if (problems.length > 0)
  fail(`the settings in ${stack.envFile}:\n  ${problems.join("\n  ")}`);

const proxy = await $`docker network inspect proxy`.quiet().nothrow();
if (proxy.exitCode !== 0)
  fail(
    "the external docker network `proxy` does not exist (the host's reverse proxy stack creates it)",
  );
const bumailNetwork = await $`docker network inspect bumail-internal`
  .quiet()
  .nothrow();
if (bumailNetwork.exitCode !== 0)
  fail(
    "the external docker network `bumail-internal` does not exist (bumail's stack creates it)",
  );
const scanNetwork = await $`docker network inspect scan-internal`
  .quiet()
  .nothrow();
if (scanNetwork.exitCode !== 0)
  fail(
    "the external docker network `scan-internal` does not exist (the host's antivirus stack creates it)",
  );

if (pushEnv(stack.values, DEPLOY_DIR, secretStat)["VAPID_KEYS_FILE"])
  step("push", `off: ${stack.values["VAPID_KEYS_FILE"]} is not on the host`);

const widget = options.ui ? widgetCheckout(stack.values, DEPLOY_DIR) : null;
if (widget && !existsSync(`${widget}/package.json`))
  fail(`--ui builds the widget: clone storix-widget to ${widget}`);

if (!options.noPull) {
  const dirs = [
    API_ROOT,
    ...(options.ui ? [uiContext(stack.values)] : []),
    ...(widget ? [widget] : []),
  ];
  for (const dir of dirs) {
    const out = (await $`git pull --ff-only`.cwd(dir).text())
      .trim()
      .split("\n")
      .pop();
    step("pull", `${dir}: ${out}`);
  }
} else {
  step("skip", "git pull (--no-pull)");
}

// Before any image or migration: a failed install leaves the stack as it was.
if (widget) {
  step("install", "the widget's dependencies");
  await bunIn(widget, "install", "--frozen-lockfile");
}

const profile = [
  ...(options.ui ? ["--profile", "ui"] : []),
  ...(options.backup ? ["--profile", "backup"] : []),
];
if (!options.backup) step("backup", BACKUP_OFF_LINE);
step(
  "build",
  `api, ${options.backup ? "backup, " : ""}s3-init (cached layers make a rerun cheap)`,
);
await stack.compose(...profile, "build");

// db:sync and db:migrate in the new image, against the running data services,
// before the api and the worker roll: a failure stops here, the old containers
// are still up.
step("migrate", "db:sync, then db:migrate (core and every workspace database)");
await stack.compose("--profile", "ops", "run", "--rm", "migrate");

// Just before `up`: the build empties the dist the running UI has mounted.
// A host page's cached loader, or an open page, may still ask for the earlier
// hashed files: they are set aside, and put back beside the new ones.
if (widget) {
  const dist = `${widget}/dist`;
  const kept = `${DEPLOY_DIR}/${KEPT_DIR}`;
  step("keep", "the current hashed widget files");
  await saveWidgetFiles(dist, kept);
  step("widget", "the widget bundle");
  await bunIn(widget, "run", "build");
  const { restored, dropped } = await restoreWidgetFiles(dist, kept);
  step(
    "restore",
    `${restored} earlier files put back, ${dropped} no longer kept`,
  );
}

step("up", "");
await stack.compose(
  ...profile,
  "up",
  "-d",
  "--remove-orphans",
  "--wait",
  "--wait-timeout",
  timeout,
);

// The build replaced the folder the UI had mounted: only a new container sees it.
if (widget) {
  step("remount", "the ui, on the new widget bundle");
  await stack.compose(...profile, ...recreateUi(timeout));
}

await stack.compose(
  ...profile,
  "ps",
  "--format",
  "table {{.Name}}\t{{.Status}}",
);
step("healthy", `${stack.namePrefix}storix is up`);

// Free the disk once the new containers are healthy (never before: a failed deploy
// keeps the old images to roll back to).
const removed = await pruneImages({
  keepTag: process.env["TAG"] ?? stack.values["TAG"] ?? "local",
  namePrefix: stack.namePrefix,
});
step("prune", `${removed} old storix image tag(s) removed, build cache > 24 h`);
