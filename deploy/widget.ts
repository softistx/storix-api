/**
 * The widget bundle a `--ui` deploy builds: the UI container bind-mounts
 * storix-widget's `dist`, and the widget's build deletes and recreates that
 * folder, so the container must be recreated afterwards (a mount of the deleted
 * folder answers 404 on /widget/*).
 */

import { dirname, resolve } from "node:path";
import { $ } from "bun";
import type { Step } from "./plan";
import { KEPT_DAYS, KEPT_DIR } from "./widget-keep";

/** The compose file's default for `WIDGET_DIST`, relative to `deploy/`. */
const SIBLING_DIST = "../../storix-widget/dist";

/**
 * The checkout to build: the sibling storix-widget, or null when `WIDGET_DIST`
 * mounts another folder, which whoever set it fills. Read as compose reads it:
 * the env file, else the shell; empty means the default.
 */
export function widgetCheckout(
  values: Record<string, string>,
  deployDir: string,
  shell: Record<string, string | undefined> = process.env,
): string | null {
  const sibling = resolve(deployDir, SIBLING_DIST);
  const set = values["WIDGET_DIST"] ?? shell["WIDGET_DIST"];
  return !set || resolve(deployDir, set) === sibling ? dirname(sibling) : null;
}

/** Runs bun in a checkout; throws on a non-zero exit, which stops the deploy. */
export async function bunIn(dir: string, ...args: string[]): Promise<void> {
  await $`${process.execPath} ${args}`
    .cwd(dir)
    .env(process.env as Record<string, string>);
}

/** The `compose` arguments that put a new `ui` container on the new bundle. */
export const recreateUi = (timeout: string): string[] => [
  "up",
  "-d",
  "--force-recreate",
  "--no-deps",
  "--wait",
  "--wait-timeout",
  timeout,
  "ui",
];

/** The steps of the widget in the plan, each at its place in the deploy. */
export function widgetSteps(input: {
  checkout: string;
  /** `docker compose ... --profile ui [--profile backup]` */
  compose: string;
  timeout: string;
}): Record<
  "pull" | "install" | "keep" | "build" | "restore" | "recreate",
  Step
> {
  const { checkout, compose, timeout } = input;
  return {
    pull: {
      name: "pull",
      detail: checkout,
      command: `git -C ${checkout} pull --ff-only`,
    },
    install: {
      name: "install",
      detail:
        "the widget's dependencies, before anything is built or migrated; a failure stops the deploy",
      command: `cd ${checkout} && bun install --frozen-lockfile`,
    },
    keep: {
      name: "keep",
      detail: `copies the current widget.*.js and chunk.*.js aside (deploy/${KEPT_DIR})`,
    },
    build: {
      name: "widget",
      detail: "the widget bundle (deletes and recreates dist)",
      command: `cd ${checkout} && bun run build`,
    },
    restore: {
      name: "restore",
      detail: `puts back in dist the widget.*.js and chunk.*.js replaced less than ${KEPT_DAYS} days ago that the new build lacks; drops the others`,
    },
    recreate: {
      name: "remount",
      detail: "the ui is recreated, so it mounts the new dist",
      command: `${compose} ${recreateUi(timeout).join(" ")}`,
    },
  };
}
