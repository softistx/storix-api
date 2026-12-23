import { describe, expect, test } from "bun:test";
import { mailKeyPath, mailProblems, mailTransportOf } from "./mail";

const ok = { exists: true, mode: 0o600 };
const none = { exists: false, mode: 0 };
const api = { MAIL_TRANSPORT: "api", MAIL_API_KEY_FILE: "./secrets/key" };

describe("mailTransportOf", () => {
  test("smtp unless api, bumail being the deprecated alias of api", () => {
    expect(mailTransportOf({})).toBe("smtp");
    expect(mailTransportOf({ MAIL_TRANSPORT: "smtp" })).toBe("smtp");
    expect(mailTransportOf({ MAIL_TRANSPORT: "api" })).toBe("api");
    expect(mailTransportOf({ MAIL_TRANSPORT: "bumail" })).toBe("api");
  });
});

describe("mailProblems", () => {
  test("smtp (the default) needs MAIL_URL and never looks at the key file", () => {
    expect(mailProblems({}, none)[0]).toContain("MAIL_URL is required");
    expect(mailProblems({ MAIL_URL: "CHANGE_ME" }, none)).toHaveLength(1);
    expect(mailProblems({ MAIL_URL: "smtp://u:p@bumail:587" }, none)).toEqual(
      [],
    );
  });

  test("api needs its key file named, present, with mode 600 or 400", () => {
    expect(mailProblems(api, ok)).toEqual([]);
    expect(mailProblems(api, { exists: true, mode: 0o400 })).toEqual([]);
    expect(mailProblems(api, none)[0]).toContain("./secrets/key is missing");
    expect(mailProblems(api, { exists: true, mode: 0o644 })[0]).toContain(
      "mode 644",
    );
    expect(mailProblems({ MAIL_TRANSPORT: "api" }, ok)[0]).toContain(
      "MAIL_API_KEY_FILE is required",
    );
    expect(
      mailProblems({ ...api, MAIL_TRANSPORT: "bumail" }, none)[0],
    ).toContain("is missing");
  });

  test("api needs the key file owned by uid 1000, the image's user", () => {
    expect(mailProblems(api, { ...ok, uid: 1000 })).toEqual([]);
    expect(mailProblems(api, { ...ok, uid: 501 })[0]).toContain(
      "owned by uid 501, not 1000",
    );
  });

  test("a backup alert needs the key file with smtp too, only with --backup", () => {
    const smtp = {
      MAIL_URL: "smtp://u:p@bumail:587",
      BACKUP_ALERT_TO: "ops@x.test",
    };
    expect(mailProblems(smtp, none)).toEqual([]);
    expect(mailProblems(smtp, none, true)).toEqual([
      "MAIL_API_KEY_FILE is required for the backup alert (BACKUP_ALERT_TO) (e.g. ./secrets/mail_api_key)",
    ]);
    const keyed = { ...smtp, MAIL_API_KEY_FILE: "./secrets/key" };
    expect(mailProblems(keyed, none, true)[0]).toContain("is missing");
    expect(mailProblems(keyed, { ...ok, uid: 1000 }, true)).toEqual([]);
    expect(mailProblems({ ...keyed, BACKUP_ALERT_TO: "" }, none, true)).toEqual(
      [],
    );
    // An unset MAIL_URL is still reported beside the key.
    expect(
      mailProblems({ BACKUP_ALERT_TO: "ops@x.test" }, none, true),
    ).toHaveLength(2);
  });

  test("the key file is resolved from deploy/", () => {
    expect(mailKeyPath({}, "/d")).toBeUndefined();
    expect(mailKeyPath({ MAIL_API_KEY_FILE: "k/key" }, "/d")).toBe("/d/k/key");
    expect(mailKeyPath({ MAIL_API_KEY_FILE: "/abs/key" }, "/d")).toBe(
      "/abs/key",
    );
  });
});
