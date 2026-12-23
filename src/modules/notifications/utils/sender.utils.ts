import { type Mailer, MailRefused } from "@softistx/mail";
import type { Mailer as NoticeMailer } from "@softistx/notify";
import type { Handler } from "@softistx/redis";
import type { mailJob } from "@/queues/mails";

export type PreparedMail = (typeof mailJob)["_output"];

export const directSender =
  (mailer: Mailer, from: string) =>
  async (mail: PreparedMail, id?: string): Promise<void> => {
    await mailer.send({
      from: { name: "storix", address: from },
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      ...(id !== undefined && { idempotencyKey: id }),
    });
  };

// The `mails` queue's handler (mails queued by an earlier release): a send
// that fails throws, and the queue retries it.
// A refusal (MailRefused: the mail cannot go as it is) is final: it is logged
// by its code, never its detail (which may quote an address), and the job is
// dropped instead of retried. Except the refusals of the key or the sender's
// domain: an operator fixes those, so the job is retried, not lost.
const RETRIED_REFUSALS = new Set([
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "SEND_SCOPE_REQUIRED",
  "SEND_DOMAIN_FORBIDDEN",
  "SEND_DOMAIN_UNVERIFIED",
  "SEND_DKIM_MISSING",
]);
const refusalCode = (error: MailRefused): string | null | undefined =>
  (error.cause as { code?: string | null } | undefined)?.code;

const isRetriedRefusal = (error: unknown): boolean =>
  error instanceof MailRefused &&
  RETRIED_REFUSALS.has(refusalCode(error) ?? "");

export const mailsHandler =
  (
    mailer: Mailer,
    from: string,
    log: (message: string) => void = (message) => console.warn(message),
  ): Handler<typeof mailJob> =>
  async ({ data, id }) => {
    try {
      await directSender(mailer, from)(data, id);
    } catch (error) {
      if (!(error instanceof MailRefused)) throw error;
      if (isRetriedRefusal(error)) throw error;
      log(
        `mails job ${id} refused, dropped: ${refusalCode(error) ?? "no code"}`,
      );
    }
  };

// The mailer the notices leave through. @softistx/notify drops a `MailRefused`
// for good and retries any other error, so a refusal an operator can fix (the
// key, the sender's domain) is handed over as a plain failure.
export const noticeMailer = (mailer: Mailer, from: string): NoticeMailer => ({
  send: async ({ idempotencyKey, ...mail }) => {
    try {
      await directSender(mailer, from)(mail, idempotencyKey);
    } catch (error) {
      if (!isRetriedRefusal(error)) throw error;
      throw new Error("the mail provider refused the sender", { cause: error });
    }
  },
});
