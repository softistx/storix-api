import { describe, expect, test } from "bun:test";
import { toObjectId } from "@softistx/mongo";
import { tenancy } from "@/config/tenancy";
import { workspacesMongo } from "@/core/workspaces";
import { noticeFixture, storedNotices } from "../../../../test/notices.harness";
import { roleArea } from "../../../../test/roles.harness";
import { recipientOf } from "../utils";
import { Notifier } from "./notifier.service";

type Area = Awaited<ReturnType<typeof roleArea>>;

function notifierOf(area: Area, locales: Record<string, "en" | "fr"> = {}) {
  const fixture = noticeFixture({ locales });
  const notifier = new Notifier({
    centre: fixture.centre,
    accounts: fixture.accounts,
    log: (message) => fixture.logs.push(message),
  });
  const scope = {
    tenant: { id: area.workspace.id, name: "Acme" },
    mongo: area.database,
    core: tenancy.core,
  } as never;
  return { ...fixture, notifier, scope };
}

const inboxOf = storedNotices;

async function shareEvent(area: Area, guestMemberId: string, actorId?: string) {
  return {
    actorId: actorId ?? area.workspace.owner.principal.accountId,
    node: { id: area.folder.id, name: "Shared" },
    principal: { type: "MEMBER" as const, id: guestMemberId },
    role: "EDITOR" as const,
  };
}

describe("the notifier", () => {
  test("a share notifies the recipient and mails them in their language", async () => {
    const a = await roleArea();
    const guest = await a.w.join(a.workspace, "MEMBER");
    const guestId = guest.user.principal.accountId;
    const n = notifierOf(a, { [guestId]: "fr" });
    await n.notifier.shared({
      scope: n.scope,
      ...(await shareEvent(a, guest.memberId)),
    });
    const inbox = await inboxOf(guestId);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({
      type: "share",
      data: { node: "Shared", role: "EDITOR" },
    });
    expect(inbox[0]?.readAt ?? null).toBeNull();
    expect(n.sent).toEqual([
      {
        to: `${guestId}@storix.test`,
        subject: "fr:notifications.mail.shared.subject",
      },
    ]);
  });

  test("a role change is its own type and mail", async () => {
    const a = await roleArea();
    const guest = await a.w.join(a.workspace, "MEMBER");
    const n = notifierOf(a);
    await n.notifier.roleChanged({
      scope: n.scope,
      ...(await shareEvent(a, guest.memberId)),
    });
    const inbox = await inboxOf(guest.user.principal.accountId);
    expect(inbox.map((x) => x.type)).toEqual(["role-changed"]);
    expect(n.sent[0]?.subject).toBe(
      "en:notifications.mail.role-changed.subject",
    );
  });

  test("a drop tells the link's maker, by mail too", async () => {
    const a = await roleArea();
    const guest = await a.w.join(a.workspace, "MEMBER");
    const n = notifierOf(a);
    await n.notifier.dropped({
      workspaceId: a.workspace.id,
      workspace: "Acme",
      ownerId: guest.user.principal.accountId,
      node: { id: a.folder.id, name: "Shared" },
    });
    const inbox = await inboxOf(guest.user.principal.accountId);
    expect(inbox.map((x) => x.type)).toEqual(["drop"]);
    expect(n.sent[0]?.subject).toBe("en:notifications.mail.drop.subject");
  });

  test("an infected file is told to its owner, by mail too", async () => {
    const a = await roleArea();
    const guest = await a.w.join(a.workspace, "MEMBER");
    const n = notifierOf(a);
    await n.notifier.infected({
      workspaceId: a.workspace.id,
      workspace: "Acme",
      ownerId: guest.user.principal.accountId,
      node: { id: a.folder.id, name: "Shared" },
    });
    const inbox = await inboxOf(guest.user.principal.accountId);
    expect(inbox.map((x) => x.type)).toEqual(["infected"]);
    expect(n.sent[0]?.subject).toBe("en:notifications.mail.infected.subject");
  });

  test("nobody is told of what they did themself", async () => {
    const a = await roleArea();
    const me = await a.w.join(a.workspace, "MEMBER");
    const n = notifierOf(a);
    await n.notifier.shared({
      scope: n.scope,
      ...(await shareEvent(a, me.memberId, me.user.principal.accountId)),
    });
    expect(await inboxOf(me.user.principal.accountId)).toEqual([]);
    expect(n.sent).toEqual([]);
  });

  test("a team grant gives one notice and one mail per member", async () => {
    const a = await roleArea();
    const one = await a.w.join(a.workspace, "MEMBER");
    const two = await a.w.join(a.workspace, "MEMBER");
    const teamId = await a.team("Crew", [one.memberId, two.memberId]);
    const n = notifierOf(a);
    await n.notifier.shared({
      scope: n.scope,
      actorId: a.workspace.owner.principal.accountId,
      node: { id: a.folder.id, name: "Shared" },
      principal: { type: "TEAM", id: teamId },
      role: "VIEWER",
    });
    expect(n.sent.map((m) => m.to).sort()).toEqual(
      [one, two].map((u) => `${u.user.principal.accountId}@storix.test`).sort(),
    );
    for (const u of [one, two]) {
      expect(await inboxOf(u.user.principal.accountId)).toHaveLength(1);
    }
  });

  test("mails off keeps the notice and sends nothing", async () => {
    const a = await roleArea();
    const guest = await a.w.join(a.workspace, "MEMBER");
    const n = notifierOf(a);
    await n.centre.preferences.update(
      recipientOf(guest.user.principal.accountId),
      { value: { share: { mail: false } } },
    );
    await n.notifier.shared({
      scope: n.scope,
      ...(await shareEvent(a, guest.memberId)),
    });
    expect(await inboxOf(guest.user.principal.accountId)).toHaveLength(1);
    expect(n.sent).toEqual([]);
  });

  test("a sender that fails is logged and the notice stands", async () => {
    const a = await roleArea();
    const guest = await a.w.join(a.workspace, "MEMBER");
    const n = notifierOf(a);
    n.failing.on = true;
    await n.notifier.shared({
      scope: n.scope,
      ...(await shareEvent(a, guest.memberId)),
    });
    expect(await inboxOf(guest.user.principal.accountId)).toHaveLength(1);
    expect(n.logs.join()).toContain("not delivered");
  });

  test("an event that cannot be notified never throws", async () => {
    const a = await roleArea();
    const n = notifierOf(a);
    await n.notifier.shared({
      scope: { tenant: { id: "bad" }, mongo: null, core: null } as never,
      actorId: "x",
      node: { id: "y", name: "z" },
      principal: { type: "MEMBER", id: "w" },
      role: "VIEWER",
    });
    expect(n.logs).toHaveLength(1);
  });
});

async function setUsage(area: Area, bytes: number, quota: number) {
  await workspacesMongo(tenancy.core).db.workspaces.raw.updateOne(
    { _id: toObjectId(area.workspace.id) },
    { $set: { quotaBytes: quota, "usage.bytes": bytes } },
  );
}

describe("the quota alerts", () => {
  test("85 % tells the owners and the admins once, the uploading one included, and 95 % tells again", async () => {
    const a = await roleArea();
    const admin = await a.w.join(a.workspace, "ADMIN");
    const member = await a.w.join(a.workspace, "MEMBER");
    const n = notifierOf(a);
    await setUsage(a, 50, 100);
    await n.notifier.usage({ scope: n.scope });
    expect(n.sent).toEqual([]);

    await setUsage(a, 85, 100);
    await n.notifier.usage({ scope: n.scope });
    await n.notifier.usage({ scope: n.scope });
    expect(n.sent).toHaveLength(2);
    expect(await inboxOf(member.user.principal.accountId)).toEqual([]);
    const adminInbox = await inboxOf(admin.user.principal.accountId);
    expect(adminInbox.map((x) => [x.type, x.data["percent"]])).toEqual([
      ["quota", 85],
    ]);

    await setUsage(a, 95, 100);
    await n.notifier.usage({ scope: n.scope });
    expect(n.sent).toHaveLength(4);
    expect(
      (await inboxOf(admin.user.principal.accountId))
        .map((x) => Number(x.data["percent"]))
        .sort((x, y) => x - y),
    ).toEqual([85, 95]);
  });

  test("usage that fell and rose again is a new crossing", async () => {
    const a = await roleArea();
    const n = notifierOf(a);
    await setUsage(a, 87, 100);
    await n.notifier.usage({ scope: n.scope });
    await setUsage(a, 10, 100);
    await n.notifier.usage({ scope: n.scope });
    await setUsage(a, 90, 100);
    await n.notifier.usage({ scope: n.scope });
    expect(n.sent).toHaveLength(2);
  });
});
