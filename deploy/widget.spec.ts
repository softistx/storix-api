import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { deploySteps } from "./plan";
import { bunIn, widgetCheckout } from "./widget";

const deployDir = "/srv/storix-api/deploy";

describe("widgetCheckout", () => {
  test("is the sibling checkout when the compose default is mounted", () => {
    for (const set of [{}, { WIDGET_DIST: "" }])
      expect(widgetCheckout(set, deployDir, {})).toBe("/srv/storix-widget");
    expect(
      widgetCheckout({ WIDGET_DIST: "/srv/storix-widget/dist" }, deployDir, {}),
    ).toBe("/srv/storix-widget");
  });

  test("is none when another folder is mounted, by the file or the shell", () => {
    const other = { WIDGET_DIST: "/srv/bundles/widget" };

    expect(widgetCheckout(other, deployDir, {})).toBeNull();
    expect(widgetCheckout({}, deployDir, other)).toBeNull();
  });
});

describe("bunIn", () => {
  test("a command that fails throws, so the deploy stops there", async () => {
    await expect(bunIn(tmpdir(), "-e", "process.exit(1)")).rejects.toThrow();
  });

  test("a command that succeeds returns", async () => {
    await expect(bunIn(tmpdir(), "-e", "0")).resolves.toBeUndefined();
  });
});

describe("the plan of a deploy with the widget", () => {
  const input = {
    options: { noPull: false, ui: true, backup: false, timeout: "300" },
    apiRoot: "/srv/storix-api",
    uiRoot: "/srv/storix-ui",
    widgetRoot: "/srv/storix-widget",
    compose: "docker compose",
    namePrefix: "",
  };
  const commands = (over: Partial<Parameters<typeof deploySteps>[0]> = {}) =>
    deploySteps({ ...input, ...over }).map((s) => s.command ?? "");
  const at = (all: string[], part: string) =>
    all.findIndex((c) => c.includes(part));

  test("installs before the images, builds before the ui starts, then recreates it", () => {
    const all = commands();
    const order = [
      "git -C /srv/storix-widget pull",
      "bun install --frozen-lockfile",
      "--profile ui build",
      "run --rm migrate",
      "bun run build",
      "up -d --remove-orphans",
      "--force-recreate --no-deps",
    ].map((part) => at(all, part));

    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
  });

  test("lists the earlier files set aside before the build and put back after", () => {
    const names = deploySteps(input).map((s) => s.name);
    const build = names.indexOf("widget");

    expect(names.slice(build - 1, build + 2)).toEqual([
      "keep",
      "widget",
      "restore",
    ]);
  });

  test("--no-pull leaves the clone as it is and still builds it", () => {
    const all = commands({ options: { ...input.options, noPull: true } });

    expect(at(all, "git -C")).toBe(-1);
    expect(at(all, "bun run build")).toBeGreaterThan(-1);
  });

  test("without --ui, or with another folder mounted, nothing of the widget", () => {
    for (const over of [
      { options: { ...input.options, ui: false } },
      { widgetRoot: null },
    ]) {
      const all = commands(over).join("\n");
      expect(all).not.toContain("storix-widget");
      expect(all).not.toContain("--force-recreate");
    }
  });
});
