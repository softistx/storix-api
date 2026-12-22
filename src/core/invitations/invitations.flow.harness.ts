import { expect } from "bun:test";
import { world } from "../../../test/workspaces.harness";

type World = Awaited<ReturnType<typeof world>>;
export type Person = Awaited<ReturnType<World["h"]["account"]>>;

export const DAY = 24 * 60 * 60 * 1000;

export const ISSUE = `mutation($scope: String!, $email: String!, $role: WorkspaceRole!) {
  issueInvitation(scope: $scope, email: $email, name: "Grace", role: $role) {
    invitation { id email role status } code
  }
}`;
export const ACCEPT = `mutation($code: String!) {
  acceptInvitation(code: $code) { scope role }
}`;
export const PREVIEW = `query($code: String!) {
  invitationPreview(code: $code) { organization role email needsPassword }
}`;

export async function setup(options: Parameters<typeof world>[0] = {}) {
  const w = await world(options);
  const workspace = await w.workspaceOf();
  const invite = async (email: string, role = "ADMIN") => {
    const issued = await w.send(workspace.owner, ISSUE, {
      workspace: workspace.id,
      variables: { scope: workspace.id, email, role },
    });
    expect(issued.errors).toBeUndefined();
    await w.h.identity.settled();
    return {
      id: issued.data?.["issueInvitation"].invitation.id as string,
      code: w.h.invitationCodeFor(email),
      issued,
    };
  };
  // A guest without a person.
  const accept = (code: string, person: Person | null) =>
    w.send(person, ACCEPT, { variables: { code } });
  const members = async () => {
    const page = await w.send(
      workspace.owner,
      "{ members(first: 50) { nodes { accountId email role } } }",
      { workspace: workspace.id },
    );
    return page.data?.["members"].nodes as {
      accountId: string;
      email: string;
      role: string;
    }[];
  };
  return { w, workspace, invite, accept, members };
}
