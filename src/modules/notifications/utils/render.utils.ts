import type { Notice, RenderContext, Rendering } from "@softistx/notify";

export type Translate = (
  language: string,
  key: string,
  params?: Record<string, string | number>,
) => string;

// The texts of a notice type are `notifications.mail.<text>.subject` and
// `.body`, the same wording the mail has always carried.
const textOfType: Record<string, string> = {
  share: "shared",
  "role-changed": "role-changed",
  quota: "quota",
  drop: "drop",
  infected: "infected",
};

// The values a text interpolates, from the notice's data. A role is worded in
// the recipient's language.
function paramsOf(
  data: Notice["data"],
  locale: string,
  translate: Translate,
): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string" || typeof value === "number") {
      params[key] = value;
    }
  }
  if (typeof params["role"] === "string") {
    params["role"] = translate(
      locale,
      `notifications.mail.role.${params["role"].toLowerCase()}`,
    );
  }
  return params;
}

// Where a notice leads in the web UI: a path of the app, with `org`, which makes
// the UI switch to that workspace, and the node or the administration section.
export function hrefOf(notice: Pick<Notice, "type" | "data">): string {
  const query = new URLSearchParams();
  const workspace = notice.data["workspaceId"];
  if (typeof workspace === "string") query.set("org", workspace);
  if (notice.type === "quota") {
    query.set("section", "storage");
    return `/administration?${query}`;
  }
  const node = notice.data["nodeId"];
  if (typeof node === "string") query.set("node", node);
  return `/shared?${query}`;
}

// What a channel shows. A push whose preview is off (the default) shows a
// generic title: no name of a person, a file or a workspace reaches a locked
// screen. A mail always has its subject; @softistx/notify adds the link, and
// drops the body while previews are off.
export function renderNotice(
  notice: Notice,
  { locale, channel, preview }: RenderContext,
  translate: Translate,
): Rendering {
  const href = hrefOf(notice);
  if (channel === "push" && !preview) {
    return { title: translate(locale, "notifications.push.title"), href };
  }
  const text = textOfType[notice.type] ?? notice.type;
  const params = paramsOf(notice.data, locale, translate);
  return {
    title: translate(locale, `notifications.mail.${text}.subject`, params),
    body: translate(locale, `notifications.mail.${text}.body`, params),
    href,
  };
}
