import { describe, expect, test } from "bun:test";
import {
  CREATE_LINK,
  codeOf,
  dayFromNow,
  linksArea,
  REISSUE_LINK,
  UPDATE_LINK,
} from "../../../../test/links.harness";

const SETTINGS =
  "mutation($input: WorkspaceSettingsInput!) { updateWorkspaceSettings(input: $input) { linkMaxDays linkPasswordRequired } }";

const fieldOf = (result: { errors?: unknown }) =>
  (result.errors as { extensions: { field?: string } }[])[0]?.extensions.field;

describe("share link policy", () => {
  test("a link lasts seven days, or what it asks within the maximum", async () => {
    const area = await linksArea();
    const { link } = await area.create(area.owner);
    const days = (Date.parse(link.expiresAt) - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(7);
    for (const [expiresAt, code] of [
      [dayFromNow(-1), "validation.errors.invalid-input"],
      [dayFromNow(400), "links.errors.policy"],
    ]) {
      const refused = await area.owner.send(CREATE_LINK, {
        input: { nodeId: area.folder.id, expiresAt },
      });
      expect(codeOf(refused)).toBe(code as string);
    }
    const none = await area.owner.send(UPDATE_LINK, {
      id: link.id,
      input: { expiresAt: null },
    });
    expect(codeOf(none)).toBe("validation.errors.invalid-input");
    expect((await area.stored()).rows).toHaveLength(1);
  });

  test("the workspace's maximum and required password are enforced", async () => {
    const area = await linksArea();
    const open = await area.create(area.owner);
    const set = await area.owner.send(SETTINGS, {
      input: { linkMaxDays: 3, linkPasswordRequired: true },
    });
    expect(set.errors).toBeUndefined();

    const input = { nodeId: area.folder.id };
    const bare = await area.owner.send(CREATE_LINK, { input });
    expect(codeOf(bare)).toBe("links.errors.policy");
    expect(fieldOf(bare)).toBe("password");
    const long = await area.owner.send(CREATE_LINK, {
      input: { ...input, password: "long-enough", expiresAt: dayFromNow(5) },
    });
    expect(fieldOf(long)).toBe("expiresAt");

    // A link made before keeps opening, but cannot be kept without a password.
    const id = open.link.id;
    for (const [query, variables] of [
      [UPDATE_LINK, { id, input: { label: "x" } }],
      [REISSUE_LINK, { id }],
    ] as const) {
      const refused = await area.owner.send(query, variables);
      expect(codeOf(refused)).toBe("links.errors.policy");
    }
    const fixed = await area.owner.send(UPDATE_LINK, {
      id,
      input: { password: "long-enough", maxDownloads: 5 },
    });
    expect(fixed.data?.["updateShareLink"]).toMatchObject({
      hasPassword: true,
      maxDownloads: 5,
    });
    const removed = await area.owner.send(UPDATE_LINK, {
      id,
      input: { password: null },
    });
    expect(fieldOf(removed)).toBe("password");

    const short = await area.create(area.owner, { password: "long-enough" });
    const days = (Date.parse(short.link.expiresAt) - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(3);
  });
});
