import { describe, expect, test } from "bun:test";
import { tenancy } from "@/config/tenancy";
import { members } from "@/config/wiring";
import { membersMongo } from "@/core/members";
import { joinWorkspace } from "./index";
import { DAY, type Person, setup } from "./invitations.flow.harness";

const REVOKE = `mutation($scope: String!, $id: ID!) { revokeInvitation(scope: $scope, id: $id) { status } }`;
const RESEND = `mutation($scope: String!, $id: ID!) { resendInvitation(scope: $scope, id: $id) { code } }`;
const REMOVE = `mutation($id: ID!) { removeMember(memberId: $id) }`;

async function invited(options: Parameters<typeof setup>[0] = {}) {
  const s = await setup(options);
  const email = s.w.h.email();
  const { id, code } = await s.invite(email, "ADMIN");
  const person = await s.w.h.account(email);
  const acceptAs = (user: Person) => s.accept(code, user);
  const seats = async () =>
    (await s.members()).filter((m) => m.email === email);
  return { ...s, email, id, code, person, acceptAs, seats };
}

// The first accept claims the invitation and never joins, as a process killed
// between the two leaves it.
async function killed() {
  let dead = true;
  const s = await invited({
    onAcceptedInvitation: async (accepted) => {
      if (!dead) {
        await joinWorkspace(membersMongo(tenancy.core), accepted, members);
      }
    },
  });
  await s.acceptAs(s.person);
  dead = false;
  return s;
}

describe("an invitation claimed by a request that never joined", () => {
  test("its account joins by accepting again", async () => {
    const { w, person, acceptAs, seats } = await killed();
    w.h.clock.advance(61_000);

    const answer = await acceptAs(person);

    expect(answer.errors).toBeUndefined();
    expect((await seats()).map((m) => m.role)).toEqual(["ADMIN"]);
  });

  test("not while the first request may still be joining", async () => {
    const { w, person, acceptAs, seats } = await killed();

    const answer = await acceptAs(person);

    expect(w.codeOf(answer)).toBe("invitations.errors.already-accepted");
    expect(await seats()).toHaveLength(0);
  });

  test("not once the invitation has lapsed", async () => {
    const { w, person, acceptAs, seats } = await killed();
    w.h.clock.advance(7 * DAY + 1000);

    const answer = await acceptAs(person);

    expect(w.codeOf(answer)).toBe("invitations.errors.already-accepted");
    expect(await seats()).toHaveLength(0);
  });

  test("a removed member cannot come back with it", async () => {
    const { w, workspace, person, acceptAs, seats } = await invited();
    await acceptAs(person);
    const memberId = await w.memberIdOf(workspace, person);
    const removed = await w.send(workspace.owner, REMOVE, {
      workspace: workspace.id,
      variables: { id: memberId },
    });
    expect(removed.errors).toBeUndefined();
    w.h.clock.advance(61_000);

    const answer = await acceptAs(person);

    expect(w.codeOf(answer)).toBe("invitations.errors.already-accepted");
    expect(await seats()).toHaveLength(0);
  });
});

// `assertOpen` runs between the read of the record and its claim: what happens
// there is what a concurrent request does.
describe("an invitation changed while it was being accepted", () => {
  async function raced(mutation: string) {
    const s = await invited();
    const refusal = await s.w.h.identity.invitations
      .accept(s.person.principal, s.code, async () => {
        const changed = await s.w.send(s.workspace.owner, mutation, {
          workspace: s.workspace.id,
          variables: { scope: s.workspace.id, id: s.id },
        });
        expect(changed.errors).toBeUndefined();
      })
      .catch((error) => error.extensions.code);
    return { ...s, refusal };
  }

  test("revoked meanwhile: says revoked", async () => {
    const { refusal, seats } = await raced(REVOKE);

    expect(refusal).toBe("invitations.errors.revoked");
    expect(await seats()).toHaveLength(0);
  });

  test("resent meanwhile: the old code is invalid", async () => {
    const { refusal, seats } = await raced(RESEND);

    expect(refusal).toBe("invitations.errors.invalid");
    expect(await seats()).toHaveLength(0);
  });
});
