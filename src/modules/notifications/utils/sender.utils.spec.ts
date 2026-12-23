import { describe, expect, test } from "bun:test";
import { createMemoryMailer, MailFailure, MailRefused } from "@softistx/mail";
import { directSender, mailsHandler, noticeMailer } from "./sender.utils";

const mail = { to: "a@storix.test", subject: "S", text: "T", html: "<p>T</p>" };

describe("the senders of a mail", () => {
  test("the direct sender mails from the product address, with the id as key", async () => {
    const mailer = createMemoryMailer();
    await directSender(mailer, "noreply@storix.test")(mail, "notification-2");
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({
      to: "a@storix.test",
      subject: "S",
      idempotencyKey: "notification-2",
    });
  });

  test("the worker's handler sends the job's mail", async () => {
    const mailer = createMemoryMailer();
    await mailsHandler(
      mailer,
      "noreply@storix.test",
    )({
      data: mail,
      id: "notification-3",
    } as never);
    expect(mailer.sent[0]?.subject).toBe("S");
  });

  test("a mailer that fails makes the handler throw, so the queue retries", async () => {
    for (const code of ["UNAUTHENTICATED", "SEND_DOMAIN_UNVERIFIED"]) {
      const config = {
        send: async () => {
          throw new MailRefused("no", { cause: { code } });
        },
      } as never;
      await expect(
        mailsHandler(
          config,
          "noreply@storix.test",
        )({
          data: mail,
          id: "n",
        } as never),
      ).rejects.toBeInstanceOf(MailRefused);
    }
    const failing = {
      send: async () => {
        throw new Error("smtp down");
      },
    } as never;
    await expect(
      mailsHandler(
        failing,
        "noreply@storix.test",
      )({
        data: mail,
        id: "n",
      } as never),
    ).rejects.toThrow("smtp down");
  });

  test("a refused mail is dropped and logged by its code, a failure still throws", async () => {
    const logs: string[] = [];
    const refusing = {
      send: async () => {
        throw new MailRefused("no", {
          cause: { code: "SEND_RECIPIENTS_SUPPRESSED" },
        });
      },
    } as never;
    await mailsHandler(refusing, "noreply@storix.test", (m) => logs.push(m))({
      data: mail,
      id: "n",
    } as never);
    expect(logs).toEqual([
      "mails job n refused, dropped: SEND_RECIPIENTS_SUPPRESSED",
    ]);
    const failing = {
      send: async () => {
        throw new MailFailure("down");
      },
    } as never;
    await expect(
      mailsHandler(
        failing,
        "noreply@storix.test",
      )({ data: mail, id: "n" } as never),
    ).rejects.toBeInstanceOf(MailFailure);
  });

  test("the notices' mailer sends from the product address", async () => {
    const mailer = createMemoryMailer();
    await noticeMailer(mailer, "noreply@storix.test").send({
      ...mail,
      idempotencyKey: "notice-1",
    });
    expect(mailer.sent[0]).toMatchObject({
      to: "a@storix.test",
      idempotencyKey: "notice-1",
    });
  });

  test("a refusal stays final for a notice, unless an operator can fix it", async () => {
    const refusing = (code: string) =>
      noticeMailer(
        {
          send: async () => {
            throw new MailRefused("no", { cause: { code } });
          },
        } as never,
        "noreply@storix.test",
      ).send(mail);
    await expect(refusing("SEND_RECIPIENTS_SUPPRESSED")).rejects.toBeInstanceOf(
      MailRefused,
    );
    await expect(refusing("SEND_DKIM_MISSING")).rejects.not.toBeInstanceOf(
      MailRefused,
    );
  });
});
