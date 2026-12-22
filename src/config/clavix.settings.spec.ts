import { afterAll, describe, expect, test } from "bun:test";
import { readClavixSettings } from "./clavix.settings";
import { clavixVariables } from "./clavix.settings.harness";

const { variables: all, remove } = clavixVariables();
afterAll(remove);

describe("readClavixSettings", () => {
  test("is undefined outside production when nothing is set", () => {
    expect(readClavixSettings({}, false)).toBeUndefined();
    expect(readClavixSettings({ CLAVIX_ISSUER: "" }, false)).toBeUndefined();
  });

  test("refuses production without the settings, naming them all", () => {
    for (const name of Object.keys(all)) {
      expect(() => readClavixSettings({}, true)).toThrow(name);
    }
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
