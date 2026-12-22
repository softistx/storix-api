import { describe, expect, test } from "bun:test";
import { fail } from "@/i18n/fail";
import { ISSUE, setup } from "./invitations.flow.harness";

const LIST = `query($scope: String!) { invitations(scope: $scope) { totalCount } }`;

describe("issuing an invitation provisions the invitee first", () => {
  test("the invited address is provisioned once", async () => {
    const provisioned: string[] = [];
    const { w, invite } = await setup({
      provisionInvitee: async (email) => {
        provisioned.push(email);
      },
    });
    const email = w.h.email();
    await invite(email);
    expect(provisioned).toEqual([email]);
  });

  test("a provider that is down: 503, nothing stored, nothing mailed", async () => {
    const { w, workspace } = await setup({
      provisionInvitee: async () => {
        throw fail("identity.errors.unavailable", { status: 503 });
      },
    });
    const email = w.h.email();
    const issued = await w.send(workspace.owner, ISSUE, {
      workspace: workspace.id,
      variables: { scope: workspace.id, email, role: "ADMIN" },
    });
    await w.h.identity.settled();
    expect(issued.response.status).toBe(503);
    expect(w.h.mailsTo(email)).toHaveLength(0);
    const list = await w.send(workspace.owner, LIST, {
      workspace: workspace.id,
      variables: { scope: workspace.id },
    });
    expect(list.data?.["invitations"].totalCount).toBe(0);
  });
});
