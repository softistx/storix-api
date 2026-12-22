import { describe, expect, test } from "bun:test";
import {
  CLAVIX_SECRET_FILES,
  CLAVIX_SETTINGS,
  clavixProblems,
  type SecretStat,
} from "./clavix";

const values: Record<string, string> = Object.fromEntries(
  CLAVIX_SETTINGS.map((name) => [name, "x"]),
);
values["CLAVIX_SECRETS_DIR"] = "/secrets";
const good: SecretStat = { isFile: true, mode: 0o100400, uid: 1000, size: 48 };

// Every file good but `name`, which is what `found` says.
const problemsWith = (name: string, found: SecretStat | undefined) =>
  clavixProblems(values, "/deploy", (path) =>
    path === `/secrets/${name}` ? found : good,
  );

describe("clavixProblems", () => {
  test("complete settings and files have no problem, at mode 400 or 600", () => {
    expect(clavixProblems(values, "/deploy", () => good)).toEqual([]);
    expect(
      clavixProblems(values, "/deploy", () => ({ ...good, mode: 0o600 })),
    ).toEqual([]);
  });

  test("no setting at all is no problem, and no file is looked at", () => {
    for (const none of [
      {},
      Object.fromEntries(CLAVIX_SETTINGS.map((name) => [name, ""])),
    ])
      expect(
        clavixProblems(none, "/deploy", () => {
          throw new Error("looked at a file");
        }),
      ).toEqual([]);
  });

  test("a single setting names every other one", () => {
    expect(
      clavixProblems({ CLAVIX_ISSUER: "x" }, "/deploy", () => good),
    ).toHaveLength(CLAVIX_SETTINGS.length - 1);
  });

  test("each setting missing, empty or CHANGE_ME is named", () => {
    for (const name of CLAVIX_SETTINGS)
      for (const value of [undefined, "", "  ", "CHANGE_ME"]) {
        const broken = { ...values };
        if (value === undefined) delete broken[name];
        else broken[name] = value;
        expect(clavixProblems(broken, "/deploy", () => good)).toEqual([
          `${name} is required: the identity settings go together`,
        ]);
      }
  });

  test("each secret file is refused when missing, empty, not a file, another user's or readable by others", () => {
    for (const name of Object.keys(CLAVIX_SECRET_FILES)) {
      const path = `/secrets/${name}`;
      expect(problemsWith(name, undefined)).toEqual([`${path} is missing`]);
      expect(problemsWith(name, { ...good, size: 0 })).toEqual([
        `${path} is empty`,
      ]);
      expect(problemsWith(name, { ...good, isFile: false })).toEqual([
        `${path} is not a regular file`,
      ]);
      expect(problemsWith(name, { ...good, uid: 501 })[0]).toContain(
        `${path} is owned by uid 501, not 1000`,
      );
      for (const mode of [0o440, 0o404, 0o644, 0o000])
        expect(problemsWith(name, { ...good, mode })).toEqual([
          `${path} has mode ${mode.toString(8)}: chmod 400`,
        ]);
    }
  });

  test("the session secret needs 32 bytes", () => {
    const short = { ...good, size: 31 };
    expect(problemsWith("storix-session-secret", short)).toEqual([
      "/secrets/storix-session-secret is shorter than 32 characters",
    ]);
    expect(problemsWith("storix-client-secret", short)).toEqual([]);
  });

  test("a relative folder is read from deploy/", () => {
    const seen: string[] = [];
    clavixProblems(
      { ...values, CLAVIX_SECRETS_DIR: "./secrets/clavix" },
      "/deploy",
      (path) => {
        seen.push(path);
        return good;
      },
    );
    expect(seen[0]).toBe("/deploy/secrets/clavix/storix-client-secret");
  });
});
