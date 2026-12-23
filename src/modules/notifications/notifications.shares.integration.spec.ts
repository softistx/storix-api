import { describe, expect, test } from "bun:test";
import { storedNotices } from "../../../test/notices.harness";
import { roleArea } from "../../../test/roles.harness";
import { CHANGE, SHARE } from "../../../test/shares.harness";

const INBOX = `{ notices(first: 50) { edges { node { id type href readAt workspaceId workspaceName nodeId nodeName } } } }`;
const MAILS_OFF = `mutation { updateNotificationPreferences(preferences: [{ type: "share", channel: MAIL, enabled: false }]) { showPreviews } }`;

type Area = Awaited<ReturnType<typeof roleArea>>;
type Person = Awaited<ReturnType<Area["w"]["join"]>>;

// What a person sees in their inbox, and the notification mails they got.
async function seen(a: Area, who: { user: Person["user"] }) {
  const inbox = await a.w.send(who.user, INBOX);
  const mails = a.w.h
    .mailsTo(who.user.email)
    .filter((mail) => mail.subject.startsWith("notifications.mail."));
  const edges = (inbox.data?.["notices"].edges ?? []) as {
    node: { type: string; href: string };
  }[];
  return { nodes: edges.map((edge) => edge.node), mails };
}

const share = (
  a: Area,
  as: Person["user"],
  principal: { type: "MEMBER" | "TEAM"; id: string },
  role: "VIEWER" | "EDITOR" = "VIEWER",
) =>
  a.w.send(as, SHARE, {
    workspace: a.workspace.id,
    variables: { id: a.folder.id, principal, role },
  });

describe("an account that leaves a workspace", () => {
  test("loses that workspace's notices", async () => {
    const a = await roleArea();
    const guest = await a.w.join(a.workspace, "MEMBER");
    await share(a, a.workspace.owner, { type: "MEMBER", id: guest.memberId });
    expect((await seen(a, guest)).nodes).toHaveLength(1);

    const removed = await a.owner.send(
      `mutation($memberId: ID!) { removeMember(memberId: $memberId) }`,
      { memberId: guest.memberId },
    );
    expect(removed.errors).toBeUndefined();
    expect(await storedNotices(guest.user.principal.accountId)).toEqual([]);
  });
});

describe("sharing notifies the people it reaches", () => {
  test("a share to a member gives them one notice and one mail, and the owner none", async () => {
    const a = await roleArea();
    const guest = await a.w.join(a.workspace, "MEMBER");
    const made = await share(a, a.workspace.owner, {
      type: "MEMBER",
      id: guest.memberId,
    });
    expect(made.errors).toBeUndefined();

    const theirs = await seen(a, guest);
    expect(theirs.nodes).toHaveLength(1);
    expect(theirs.nodes[0]).toMatchObject({
      type: "share",
      href: `/shared?org=${a.workspace.id}&node=${a.folder.id}`,
      workspaceId: a.workspace.id,
      workspaceName: expect.any(String),
      nodeId: a.folder.id,
      nodeName: "Shared",
    });
    const [stored] = await storedNotices(guest.user.principal.accountId);
    expect(stored?.data).toMatchObject({
      node: "Shared",
      role: "VIEWER",
      actorId: a.workspace.owner.principal.accountId,
    });
    expect(theirs.mails).toHaveLength(1);
    expect(theirs.mails[0]?.subject).toBe("notifications.mail.shared.subject");

    const mine = await seen(a, { user: a.workspace.owner });
    expect(mine.nodes).toEqual([]);
    expect(mine.mails).toEqual([]);
  });

  test("a share to a team gives exactly one notice and one mail per member", async () => {
    const a = await roleArea();
    const crew = [
      await a.w.join(a.workspace, "MEMBER"),
      await a.w.join(a.workspace, "MEMBER"),
      await a.w.join(a.workspace, "MEMBER"),
    ];
    const outsider = await a.w.join(a.workspace, "MEMBER");
    const teamId = await a.team(
      "Crew",
      crew.map((c) => c.memberId),
    );
    const made = await share(a, a.workspace.owner, {
      type: "TEAM",
      id: teamId,
    });
    expect(made.errors).toBeUndefined();

    for (const member of crew) {
      const got = await seen(a, member);
      expect(got.nodes).toHaveLength(1);
      expect(got.mails).toHaveLength(1);
    }
    const none = await seen(a, outsider);
    expect(none.nodes).toEqual([]);
    expect(none.mails).toEqual([]);
    expect((await seen(a, { user: a.workspace.owner })).mails).toEqual([]);
  });

  test("a team member who shares with their own team tells the others, never themself", async () => {
    const a = await roleArea();
    const sharer = await a.w.join(a.workspace, "MEMBER");
    const mate = await a.w.join(a.workspace, "MEMBER");
    const teamId = await a.team("Pair", [sharer.memberId, mate.memberId]);
    // The owner makes the first member an editor, who may then share.
    const first = await share(
      a,
      a.workspace.owner,
      { type: "MEMBER", id: sharer.memberId },
      "EDITOR",
    );
    expect(first.errors).toBeUndefined();
    const before = await seen(a, sharer);

    const made = await share(a, sharer.user, { type: "TEAM", id: teamId });
    expect(made.errors).toBeUndefined();

    const mine = await seen(a, sharer);
    expect(mine.nodes).toHaveLength(before.nodes.length);
    expect(mine.mails).toHaveLength(before.mails.length);
    const theirs = await seen(a, mate);
    expect(theirs.nodes).toHaveLength(1);
    expect(theirs.mails).toHaveLength(1);
  });

  test("sharing with oneself notifies nobody", async () => {
    const a = await roleArea();
    const ownerSeat = await a.w.memberIdOf(a.workspace, a.workspace.owner);
    await share(a, a.workspace.owner, { type: "MEMBER", id: ownerSeat });
    const mine = await seen(a, { user: a.workspace.owner });
    expect(mine.nodes).toEqual([]);
    expect(mine.mails).toEqual([]);
  });

  test("changing a role tells the recipient once, and only when the role changed", async () => {
    const a = await roleArea();
    const guest = await a.w.join(a.workspace, "MEMBER");
    const made = await share(a, a.workspace.owner, {
      type: "MEMBER",
      id: guest.memberId,
    });
    const grantId = made.data?.["shareNode"].id as string;
    const change = (role: "VIEWER" | "EDITOR") =>
      a.w.send(a.workspace.owner, CHANGE, {
        workspace: a.workspace.id,
        variables: { id: a.folder.id, grantId, role },
      });

    expect((await change("EDITOR")).errors).toBeUndefined();
    const got = await seen(a, guest);
    const stored = await storedNotices(guest.user.principal.accountId);
    expect(stored.map((n) => [n.type, n.data["role"]]).sort()).toEqual([
      ["role-changed", "EDITOR"],
      ["share", "VIEWER"],
    ]);
    expect(got.mails.map((m) => m.subject).sort()).toEqual([
      "notifications.mail.role-changed.subject",
      "notifications.mail.shared.subject",
    ]);

    expect((await change("EDITOR")).errors).toBeUndefined();
    expect((await seen(a, guest)).nodes).toHaveLength(2);
  });

  test("with share mails off the notice is stored and no mail is sent", async () => {
    const a = await roleArea();
    const guest = await a.w.join(a.workspace, "MEMBER");
    const off = await a.w.send(guest.user, MAILS_OFF);
    expect(off.errors).toBeUndefined();
    await share(a, a.workspace.owner, { type: "MEMBER", id: guest.memberId });
    const got = await seen(a, guest);
    expect(got.nodes).toHaveLength(1);
    expect(got.mails).toEqual([]);
  });

  test("a share that is refused notifies nobody", async () => {
    const a = await roleArea();
    const guest = await a.w.join(a.workspace, "MEMBER");
    const once = { type: "MEMBER" as const, id: guest.memberId };
    await share(a, a.workspace.owner, once);
    const again = await share(a, a.workspace.owner, once);
    expect(a.w.codeOf(again)).toBe("shares.errors.already-shared");
    expect((await seen(a, guest)).nodes).toHaveLength(1);
  });
});
