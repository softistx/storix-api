import { describe, expect, test } from "bun:test";
import { tenancy } from "@/config/tenancy";
import { members } from "@/config/wiring";
import { addMember, membershipOf, membersMongo } from "@/core/members";
import { joinWorkspace } from "./index";
import { DAY, PREVIEW, setup } from "./invitations.flow.harness";

const ACCEPT_AS_VIEWER = `mutation($code: String!) {
  acceptInvitationAsViewer(code: $code) { scope role }
}`;
const REVOKE = `mutation($scope: String!, $id: ID!) { revokeInvitation(scope: $scope, id: $id) { status } }`;

type Setup = Awaited<ReturnType<typeof setup>>;
type Person = Awaited<ReturnType<Setup["w"]["h"]["account"]>>;

// An invitation, and the account that holds the invited address.
async function invited(options: Parameters<typeof setup>[0] = {}) {
  const s = await setup(options);
  const email = s.w.h.email();
  const { id, code } = await s.invite(email, "ADMIN");
  const person = await s.w.h.account(email);
  const acceptAs = (user: Person | null) =>
    s.w.send(user, ACCEPT_AS_VIEWER, { variables: { code } });
  const seats = async () =>
    (await s.members()).filter((m) => m.email === email);
  const preview = () => s.w.send(null, PREVIEW, { variables: { code } });
  return { ...s, email, id, code, person, acceptAs, seats, preview };
}

describe("accepting an invitation as the signed-in person", () => {
  test("the invited address joins with the invited role", async () => {
    const { w, workspace, person, acceptAs, seats } = await invited();
    const answer = await acceptAs(person);
    expect(answer.errors).toBeUndefined();
    expect(answer.data?.["acceptInvitationAsViewer"]).toEqual({
      scope: workspace.id,
      role: "ADMIN",
    });
    expect((await seats()).map((m) => m.role)).toEqual(["ADMIN"]);
    expect(w.codeOf(await acceptAs(person))).toBe(
      "invitations.errors.already-accepted",
    );
    expect(await seats()).toHaveLength(1);
  });

  test("another address is refused with 403", async () => {
    const { w, acceptAs, seats } = await invited();
    const answer = await acceptAs(await w.h.account());
    expect(w.codeOf(answer)).toBe("invitations.errors.wrong-address");
    expect(answer.response.status).toBe(403);
    expect(await seats()).toHaveLength(0);
  });

  test("an unverified address is refused with 403", async () => {
    const { w, person, acceptAs, seats, preview } = await invited();
    const authenticate = w.h.identity.authenticate;
    w.h.identity.authenticate = async (...args) => {
      const viewer = await authenticate(...args);
      return viewer && { ...viewer, emailVerified: false };
    };
    const answer = await acceptAs(person);
    w.h.identity.authenticate = authenticate;
    expect(answer.response.status).toBe(403);
    expect(await seats()).toHaveLength(0);
    expect((await preview()).errors).toBeUndefined();
  });

  test("a guest is refused with 401", async () => {
    const { acceptAs, seats } = await invited();
    expect((await acceptAs(null)).response.status).toBe(401);
    expect(await seats()).toHaveLength(0);
  });

  test("two parallel accepts give one member", async () => {
    const { person, acceptAs, seats } = await invited();
    const answers = await Promise.all([acceptAs(person), acceptAs(person)]);
    expect(answers.filter((a) => !a.errors)).toHaveLength(1);
    expect(await seats()).toHaveLength(1);
  });

  test("an existing member keeps their role", async () => {
    const { workspace, person, acceptAs, seats } = await invited();
    await addMember(membersMongo(tenancy.core), {
      workspaceId: workspace.id,
      accountId: person.principal.accountId,
      role: "MEMBER",
      actorId: workspace.owner.principal.accountId,
    });
    const answer = await acceptAs(person);
    expect(answer.data?.["acceptInvitationAsViewer"]).toEqual({
      scope: workspace.id,
      role: "MEMBER",
    });
    expect((await seats()).map((m) => m.role)).toEqual(["MEMBER"]);
  });

  test("a failed join leaves the invitation pending", async () => {
    let failing = true;
    const { person, acceptAs, seats, preview } = await invited({
      onAcceptedInvitation: async (accepted) => {
        if (failing) throw new Error("the join failed");
        await joinWorkspace(membersMongo(tenancy.core), accepted, members);
      },
    });
    expect((await acceptAs(person)).errors).toBeDefined();
    expect(await seats()).toHaveLength(0);
    expect((await preview()).errors).toBeUndefined();
    failing = false;
    expect((await acceptAs(person)).errors).toBeUndefined();
    expect(await seats()).toHaveLength(1);
  });

  // The account signs in after the clock moved: its session would lapse too.
  test("an expired code is refused", async () => {
    const { w, workspace, invite } = await setup();
    const email = w.h.email();
    const { code } = await invite(email);
    w.h.clock.advance(7 * DAY + 1000);
    const person = await w.h.account(email);
    const answer = await w.send(person, ACCEPT_AS_VIEWER, {
      variables: { code },
    });
    expect(w.codeOf(answer)).toBe("invitations.errors.expired");
    const seat = membershipOf(membersMongo(tenancy.core));
    expect(await seat(workspace.id, person.principal.accountId)).toBeFalsy();
  });

  test("a revoked code is refused", async () => {
    const { w, workspace, id, person, acceptAs, seats } = await invited();
    const revoked = await w.send(workspace.owner, REVOKE, {
      workspace: workspace.id,
      variables: { scope: workspace.id, id },
    });
    expect(revoked.errors).toBeUndefined();
    const answer = await acceptAs(person);
    expect(answer.errors).toBeDefined();
    expect(answer.response.status).toBeLessThan(500);
    expect(await seats()).toHaveLength(0);
  });
});
