import type { InvitationMessage } from "@softistx/alxia-operators";
import type { MailMessage } from "@softistx/mail";

type Translate = (
  language: string,
  key: string,
  params?: Record<string, string | number>,
) => string;

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

const escaped = (value: string) =>
  value.replace(/[&<>"]/g, (character) => ESCAPES[character] ?? character);

// The invitation to run the platform. The token travels in the link's
// fragment, which no server log sees, and nowhere else.
export function operatorInvitationMail(
  message: InvitationMessage,
  options: {
    language: string;
    translate: Translate;
    uiOrigin: string;
    from: string;
  },
): MailMessage {
  const { language, translate } = options;
  const link = `${options.uiOrigin}/platform/invitations/accept#${message.token}`;
  const role = translate(language, `platform.mail.role.${message.role}`);
  const body = translate(language, "platform.mail.invitation.body", { role });
  return {
    from: { name: "storix", address: options.from },
    to: message.email,
    subject: translate(language, "platform.mail.invitation.subject"),
    text: `${body}\n\n${link}\n`,
    html: `<p>${escaped(body)}</p><p><a href="${escaped(link)}">${escaped(link)}</a></p>`,
  };
}
