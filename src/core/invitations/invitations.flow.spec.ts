import { describe, expect, test } from "bun:test";
import { DAY, ISSUE, PREVIEW, setup } from "./invitations.flow.harness";

describe("an invitation", () => {
  test("is mailed, previewed, accepted by the invitee and makes a member", async () => {
    const { w, workspace, invite, accept, members } = await setup();
    const email = w.h.email();
    const { code, issued } = await invite(email);
    // The code reaches the invitee's inbox only: the response keeps it back.
    expect(issued.data?.["issueInvitation"].code).toBeNull();
    expect(w.h.mailsTo(email)).toHaveLength(1);

    const preview = await w.send(null, PREVIEW, { variables: { code } });
    expect(preview.errors).toBeUndefined();
    expect(preview.data?.["invitationPreview"]).toEqual({
      organization: `Name ${workspace.slug}`,
      role: "ADMIN",
      email,
      needsPassword: true,
    });

    const person = await w.h.account(email);
    const accepted = await accept(code, person);
    expect(accepted.errors).toBeUndefined();
    expect(accepted.data?.["acceptInvitation"]).toEqual({
      scope: workspace.id,
      role: "ADMIN",
    });
    const listed = await members();
    expect(
      listed.find((m) => m.accountId === person.principal.accountId),
    ).toMatchObject({ email, role: "ADMIN" });
    const mine = await w.send(person, "{ myWorkspaces { id myRole } }");
    expect(mine.data?.["myWorkspaces"]).toEqual([
      { id: workspace.id, myRole: "ADMIN" },
    ]);
  });

  test("a spent code is refused, as is an unknown one", async () => {
    const { w, invite, accept, members } = await setup();
    const email = w.h.email();
    const { code } = await invite(email);
    const person = await w.h.account(email);
    expect((await accept(code, person)).errors).toBeUndefined();
    const again = await accept(code, person);
    expect(w.codeOf(again)).toBe("invitations.errors.already-accepted");
    expect(again.response.status).toBe(400);
    expect(await members()).toHaveLength(2);

    const unknown = await accept("a".repeat(43), person);
    expect(w.codeOf(unknown)).toBe("invitations.errors.invalid");
    const preview = await w.send(null, PREVIEW, { variables: { code } });
    expect(w.codeOf(preview)).toBe("invitations.errors.already-accepted");
  });

  test("a code past its seven days is refused", async () => {
    const { w, invite, accept } = await setup();
    const email = w.h.email();
    const { code } = await invite(email);
    w.h.clock.advance(7 * DAY + 1000);
    const refused = await accept(code, await w.h.account(email));
    expect(w.codeOf(refused)).toBe("invitations.errors.expired");
    const preview = await w.send(null, PREVIEW, { variables: { code } });
    expect(w.codeOf(preview)).toBe("invitations.errors.expired");
  });

  test("a code of a workspace that is no longer active is refused, preview and accept", async () => {
    const { w, workspace, invite, accept } = await setup();
    const email = w.h.email();
    const { code } = await invite(email);
    await w.archive(workspace);
    const preview = await w.send(null, PREVIEW, { variables: { code } });
    expect(w.codeOf(preview)).toBe("invitations.errors.invalid");
    const refused = await accept(code, await w.h.account(email));
    expect(w.codeOf(refused)).toBe("invitations.errors.invalid");
    expect(refused.response.status).toBe(400);
  });

  test("a code just inside its seven days still works", async () => {
    const { w, invite, accept } = await setup();
    const email = w.h.email();
    const { code } = await invite(email);
    w.h.clock.advance(7 * DAY - 60_000);
    const person = await w.h.account(email);
    expect((await accept(code, person)).errors).toBeUndefined();
  });

  test("a current member cannot be invited", async () => {
    const { w, workspace } = await setup();
    const member = await w.join(workspace, "MEMBER");
    const before = w.h.mailsTo(member.user.email).length;
    const refused = await w.send(workspace.owner, ISSUE, {
      workspace: workspace.id,
      variables: {
        scope: workspace.id,
        email: member.user.email,
        role: "MEMBER",
      },
    });
    expect(w.codeOf(refused)).toBe("invitations.errors.already-member");
    expect(refused.response.status).toBe(409);
    expect(w.h.mailsTo(member.user.email)).toHaveLength(before);
  });
});
