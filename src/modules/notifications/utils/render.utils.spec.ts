import { describe, expect, test } from "bun:test";
import type { Notice } from "@softistx/notify";
import { hrefOf, renderNotice, type Translate } from "./render.utils";

const notice = {
  type: "share",
  data: { workspaceId: "w1", nodeId: "n1", node: "Plans", role: "EDITOR" },
} as unknown as Notice;

const translate: Translate = (language, key, params) =>
  `${language}:${key}${params ? ` ${JSON.stringify(params)}` : ""}`;

describe("a rendered notice", () => {
  test("is worded in the recipient's language, the role included", () => {
    const shown = renderNotice(
      notice,
      { locale: "fr", channel: "inApp", preview: true },
      translate,
    );
    expect(shown.title).toStartWith("fr:notifications.mail.shared.subject");
    expect(shown.body).toStartWith("fr:notifications.mail.shared.body");
    expect(shown.body).toContain("fr:notifications.mail.role.editor");
    expect(shown.href).toBe("/shared?org=w1&node=n1");
  });

  test("a push without preview has a generic title and no body", () => {
    expect(
      renderNotice(
        notice,
        { locale: "en", channel: "push", preview: false },
        translate,
      ),
    ).toEqual({
      title: "en:notifications.push.title",
      href: "/shared?org=w1&node=n1",
    });
  });

  test("a push with preview is worded as the notice", () => {
    expect(
      renderNotice(
        notice,
        { locale: "en", channel: "push", preview: true },
        translate,
      ).body,
    ).toContain("Plans");
  });

  test("a quota notice leads to the administration", () => {
    expect(hrefOf({ type: "quota", data: { workspaceId: "w1" } })).toBe(
      "/administration?org=w1&section=storage",
    );
  });
});
