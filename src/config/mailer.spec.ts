import { describe, expect, test } from "bun:test";
import { type Mailer, MailFailure, MailRefused } from "@softistx/mail";
import {
  buildMailer,
  bumailKeyOf,
  lazyMailer,
  type MailSettings,
  probeMailer,
  transportOf,
} from "./mailer";

const settings: MailSettings = {
  transport: "api",
  smtpUrl: undefined,
  bumailUrl: "http://bumail-app:8090/graphql",
  keyFile: "/run/secrets/mail_api_key",
  from: "no-reply@softistx.com",
  production: true,
};
const key = () => "bumail_test\n";

describe("the server's mailer", () => {
  test("api reads its key from the file and builds a mailer", () => {
    expect(typeof buildMailer(settings, key).send).toBe("function");
  });

  test("production refuses api without a key file", () => {
    expect(() => buildMailer({ ...settings, keyFile: undefined }, key)).toThrow(
      "BUMAIL_API_KEY_FILE is required",
    );
  });

  test("a key that is unreadable or not a bumail_ key is refused, without quoting it", () => {
    expect(() => buildMailer(settings, () => "secret-value")).toThrow(
      "does not hold a bumail_ key",
    );
    expect(() => bumailKeyOf("/k", () => "  ")).toThrow("bumail_");
    expect(() =>
      bumailKeyOf("/k", () => {
        throw new Error("EACCES");
      }),
    ).toThrow("cannot be read");
    try {
      buildMailer(settings, () => "secret-value");
    } catch (error) {
      expect(String(error)).not.toContain("secret-value");
    }
  });

  test("smtp needs MAIL_URL", () => {
    const smtp = { ...settings, transport: "smtp" as const };
    expect(() => buildMailer(smtp, key)).toThrow("MAIL_URL is required");
    expect(
      typeof buildMailer({ ...smtp, smtpUrl: "smtp://localhost:1025" }, key)
        .send,
    ).toBe("function");
  });

  test("production defaults to smtp; elsewhere an unset transport falls back to the console", () => {
    const unset = { ...settings, transport: undefined, keyFile: undefined };
    expect(transportOf(unset)).toBe("smtp");
    expect(() => buildMailer(unset)).toThrow("MAIL_URL is required");
    const dev = { ...settings, transport: undefined, production: false };
    expect(typeof buildMailer({ ...dev, keyFile: undefined }).send).toBe(
      "function",
    );
  });
});

const failing = (error: Error): Mailer => ({
  send: () => Promise.reject(error),
});

describe("the boot probe", () => {
  test("a refused key stops the boot", async () => {
    const error = new MailRefused("refused", {
      cause: { code: "UNAUTHENTICATED" },
    });
    await expect(probeMailer(failing(error), () => {})).rejects.toThrow(
      "UNAUTHENTICATED",
    );
  });

  test("a probe the service answers for any other reason passes", async () => {
    const error = new MailRefused("refused", {
      cause: { code: "SEND_DOMAIN_FORBIDDEN" },
    });
    await expect(
      probeMailer(failing(error), () => {}),
    ).resolves.toBeUndefined();
    await expect(
      probeMailer({ send: async () => ({}) as never }),
    ).resolves.toBeUndefined();
  });

  test("an outage only warns, anything else is rethrown", async () => {
    const warnings: string[] = [];
    await probeMailer(failing(new MailFailure("down")), (m) =>
      warnings.push(m),
    );
    expect(warnings).toHaveLength(1);
    await expect(
      probeMailer(failing(new TypeError("bug")), () => {}),
    ).rejects.toThrow("bug");
  });
});

describe("the lazy mailer", () => {
  test("builds nothing until it sends", () => {
    expect(typeof lazyMailer().send).toBe("function");
  });
});
