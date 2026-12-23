import { describe, expect, test } from "bun:test";
import type { SecretStat } from "./clavix";
import { pushEnv, pushProblems } from "./push";

const values = { VAPID_KEYS_FILE: "./secrets/vapid_keys.json" };
const good: SecretStat = {
  isFile: true,
  mode: 0o100600,
  uid: 1000,
  size: 200,
};
const absent = () => undefined;
const found = (over: Partial<SecretStat> = {}) => {
  return () => ({ ...good, ...over });
};

describe("pushEnv", () => {
  test("a file named but not on the host is mounted as /dev/null", () => {
    expect(pushEnv(values, "/d", absent)).toEqual({
      VAPID_KEYS_FILE: "/dev/null",
    });
  });

  test("nothing is overridden without a name, or when the file is there", () => {
    expect(pushEnv({}, "/d", absent)).toEqual({});
    expect(pushEnv(values, "/d", found())).toEqual({});
  });

  test("the path is relative to deploy/", () => {
    const seen: string[] = [];
    pushEnv(values, "/d", (path) => {
      seen.push(path);
      return good;
    });
    expect(seen).toEqual(["/d/secrets/vapid_keys.json"]);
  });
});

describe("pushProblems", () => {
  test("unset or absent: push is off, no problem", () => {
    expect(pushProblems({}, "/d", found())).toEqual([]);
    expect(pushProblems(values, "/d", absent)).toEqual([]);
  });

  test("mode 600 or 400 owned by the image user is accepted", () => {
    expect(pushProblems(values, "/d", found())).toEqual([]);
    expect(pushProblems(values, "/d", found({ mode: 0o100400 }))).toEqual([]);
  });

  test("a wider mode, another owner or a directory is refused", () => {
    const wide = pushProblems(values, "/d", found({ mode: 0o100644, uid: 0 }));
    expect(wide).toHaveLength(2);
    expect(wide[0]).toContain("chmod 600");
    expect(wide[1]).toContain("chown 1000:1000");
    expect(pushProblems(values, "/d", found({ isFile: false }))).toEqual([
      "./secrets/vapid_keys.json is not a regular file",
    ]);
  });
});
