import { describe, expect, test } from "bun:test";
import { mailKeyPath, mailProblems } from "./mail";

describe("mailProblems", () => {
  const ok = { exists: true, mode: 0o600 };

  test("bumail (the default) needs its key file with mode 600 or 400", () => {
    expect(mailProblems({}, ok)).toEqual([]);
    expect(mailProblems({}, { exists: true, mode: 0o400 })).toEqual([]);
    expect(mailProblems({}, { exists: false, mode: 0 })[0]).toContain(
      "secrets/mail_api_key is missing",
    );
    expect(mailProblems({}, { exists: true, mode: 0o644 })[0]).toContain(
      "mode 644",
    );
  });

  test("smtp needs MAIL_URL, not the key file", () => {
    const smtp = { MAIL_TRANSPORT: "smtp" };
    const none = { exists: false, mode: 0 };
    expect(mailProblems(smtp, none)).toEqual([
      "MAIL_URL is required with MAIL_TRANSPORT=smtp",
    ]);
    expect(
      mailProblems({ ...smtp, MAIL_URL: "smtp://u:p@bumail:587" }, none),
    ).toEqual([]);
  });

  test("the key file's name comes from MAIL_API_KEY_FILE", () => {
    const missing = { exists: false, mode: 0 };
    expect(mailProblems({ MAIL_API_KEY_FILE: "/k/key" }, missing)[0]).toContain(
      "/k/key is missing",
    );
    expect(mailKeyPath({}, "/d")).toBe("/d/secrets/mail_api_key");
    expect(mailKeyPath({ MAIL_API_KEY_FILE: "k/key" }, "/d")).toBe("/d/k/key");
    expect(mailKeyPath({ MAIL_API_KEY_FILE: "/abs/key" }, "/d")).toBe(
      "/abs/key",
    );
  });
});
