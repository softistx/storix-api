import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readClavixSettings } from "./clavix.settings";

const dir = mkdtempSync(join(tmpdir(), "storix-clavix-"));
const file = (name: string, content: string) => {
  const path = join(dir, name);
  writeFileSync(path, content);
  chmodSync(path, 0o600);
  return path;
};
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const all = {
  CLAVIX_ISSUER: "https://issuer.storix.test",
  CLAVIX_AUDIENCE: "https://api.storix.test/",
  CLAVIX_API_ORIGIN: "https://api.storix.test",
  CLAVIX_SCOPE: "storix:api",
  CLAVIX_WEBHOOK_SECRET_FILE: file("webhook", "w".repeat(32)),
  CLAVIX_MACHINE_CLIENT_ID: "machine",
  CLAVIX_MACHINE_SECRET_FILE: file("machine", "m".repeat(32)),
};

describe("readClavixSettings", () => {
  test("is undefined when nothing is set, empty values included", () => {
    expect(readClavixSettings({}, true)).toBeUndefined();
    expect(readClavixSettings({ CLAVIX_ISSUER: "" }, true)).toBeUndefined();
  });

  test("reads a full set", () => {
    expect(readClavixSettings(all, true)).toMatchObject({
      issuer: all.CLAVIX_ISSUER,
      origin: all.CLAVIX_API_ORIGIN,
      scope: "storix:api",
      machineSecretFile: all.CLAVIX_MACHINE_SECRET_FILE,
    });
  });

  test.each(Object.keys(all))("refuses a set without %s", (name) => {
    expect(() => readClavixSettings({ ...all, [name]: "" }, true)).toThrow(
      name,
    );
  });

  test("refuses an http origin in production", () => {
    expect(() =>
      readClavixSettings(
        { ...all, CLAVIX_API_ORIGIN: "http://api.storix.test" },
        true,
      ),
    ).toThrow("CLAVIX_API_ORIGIN");
  });
});
