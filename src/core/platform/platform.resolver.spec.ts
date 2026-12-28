import { beforeAll, describe, expect, test } from "bun:test";
import { Kind, parse } from "graphql";
import { platformWorld } from "~/platform.harness";
import { clientFields } from "../clients/allow-list";
import typeDefs from "./platform.graphqls" with { type: "text" };

type World = Awaited<ReturnType<typeof platformWorld>>;
type User = Awaited<ReturnType<World["h"]["account"]>>;

const ID = "0123456789abcdef01234567";
const WORKSPACE = "{ id suspendedAt plan quotaBytes }";

// One valid document per console field, so a refusal is the guard's and never
// the validation's.
const OPERATIONS = {
  operators: "{ operators { id } }",
  operatorInvitations: "{ operatorInvitations { id } }",
  platformLog: "{ platformLog { items { id } } }",
  platformWorkspaces: "{ platformWorkspaces { nodes { id } } }",
  platformWorkspace: `{ platformWorkspace(id: "${ID}") { id } }`,
  inviteOperator: `mutation { inviteOperator(email: "a@storix.test", role: ADMIN) { id } }`,
  resendOperatorInvitation: `mutation { resendOperatorInvitation(id: "${ID}") { id } }`,
  revokeOperatorInvitation: `mutation { revokeOperatorInvitation(id: "${ID}") }`,
  changeOperatorRole: `mutation { changeOperatorRole(id: "${ID}", role: ADMIN) { id } }`,
  revokeOperator: `mutation { revokeOperator(id: "${ID}") }`,
  createPlatformWorkspace: `mutation { createPlatformWorkspace(input: { name: "N", slug: "n-n", ownerEmail: "a@storix.test" }) { id } }`,
  suspendWorkspace: `mutation { suspendWorkspace(id: "${ID}") ${WORKSPACE} }`,
  restoreWorkspace: `mutation { restoreWorkspace(id: "${ID}") ${WORKSPACE} }`,
  setWorkspacePlan: `mutation { setWorkspacePlan(id: "${ID}", plan: TEAM) ${WORKSPACE} }`,
  setWorkspaceQuota: `mutation { setWorkspaceQuota(id: "${ID}", quotaBytes: 10) ${WORKSPACE} }`,
};

// The two fields a person who is no operator may ask.
const OPEN = {
  operatorRole: "{ operatorRole }",
  acceptOperatorInvitation: `mutation { acceptOperatorInvitation(token: "nope") { id } }`,
};

const MANAGE = [
  "operatorInvitations",
  "inviteOperator",
  "resendOperatorInvitation",
  "revokeOperatorInvitation",
  "changeOperatorRole",
  "revokeOperator",
];
const VIEW = [
  "operators",
  "platformLog",
  "platformWorkspaces",
  "platformWorkspace",
];
// What a read the guard lets through still refuses: `ID` names no workspace.
const PAST_GUARD: Record<string, string> = {
  platformWorkspace: "workspaces.errors.not-found",
};

function rootFields(): string[] {
  return parse(typeDefs as unknown as string).definitions.flatMap((node) =>
    node.kind === Kind.OBJECT_TYPE_EXTENSION &&
    ["Query", "Mutation"].includes(node.name.value)
      ? (node.fields ?? []).map((field) => field.name.value)
      : [],
  );
}

let w: World;
let outsider: User;
let owner: User;
let admin: User;
let viewer: User;

beforeAll(async () => {
  w = await platformWorld();
  outsider = await w.h.account();
  owner = await w.operator("owner");
  admin = await w.operator("admin");
  viewer = await w.operator("viewer");
});

const codeFor = async (user: User | null, query: string) =>
  w.codeOf(await w.send(user, query));

describe("the console's guard", () => {
  test("every root field of the module has a case", () => {
    expect([...Object.keys(OPERATIONS), ...Object.keys(OPEN)].sort()).toEqual(
      rootFields().sort(),
    );
  });

  test("without a session every field is 401", async () => {
    for (const query of [
      ...Object.values(OPERATIONS),
      ...Object.values(OPEN),
    ]) {
      expect(await codeFor(null, query)).toBe("auth.errors.unauthenticated");
    }
  });

  test("whoever is no operator is answered 404 on every console operation", async () => {
    // A workspace owner is no operator either.
    const { owner: workspaceOwner } = await w.workspaceOf();
    for (const user of [outsider, workspaceOwner]) {
      for (const [name, query] of Object.entries(OPERATIONS)) {
        expect([name, await codeFor(user, query)]).toEqual([
          name,
          "platform.errors.not-found",
        ]);
      }
    }
  });

  test("the open fields answer a non-operator without opening anything", async () => {
    const result = await w.send(outsider, OPEN.operatorRole);
    expect(result.data).toEqual({ operatorRole: null });
    expect(await codeFor(outsider, OPEN.acceptOperatorInvitation)).toBe(
      "platform.errors.invitation-invalid",
    );
  });

  test("a viewer reads and no more", async () => {
    for (const [name, query] of Object.entries(OPERATIONS)) {
      const code = await codeFor(viewer, query);
      if (VIEW.includes(name)) {
        expect([name, code]).toEqual([name, PAST_GUARD[name]]);
      } else {
        expect([name, code]).toEqual([name, "platform.errors.forbidden"]);
      }
    }
  });

  test("an admin reads and runs workspaces, but manages no operator", async () => {
    for (const [name, query] of Object.entries(OPERATIONS)) {
      const code = await codeFor(admin, query);
      if (MANAGE.includes(name)) {
        expect([name, code]).toEqual([name, "platform.errors.forbidden"]);
      } else {
        expect(code).not.toBe("platform.errors.forbidden");
        expect(code).not.toBe("platform.errors.not-found");
      }
    }
  });

  test("an owner passes every guard", async () => {
    for (const name of [...VIEW, "operatorInvitations"]) {
      const query = OPERATIONS[name as keyof typeof OPERATIONS];
      expect([name, await codeFor(owner, query)]).toEqual([
        name,
        PAST_GUARD[name],
      ]);
    }
  });

  test("an operator has no way into a workspace they do not belong to", async () => {
    const workspace = await w.workspaceOf();
    for (const query of [
      "{ members(first: 1) { nodes { id } } }",
      "{ roots { id } }",
      `mutation { createFolder(input: { name: "x" }) { id } }`,
    ]) {
      const asOwner = await w.send(owner, query, { workspace: workspace.id });
      const asOutsider = await w.send(outsider, query, {
        workspace: workspace.id,
      });
      expect(asOwner.errors).toBeDefined();
      expect(w.codeOf(asOwner)).toBe(w.codeOf(asOutsider));
    }
  });
});

describe("operators", () => {
  const invite = (user: User, email: string) =>
    w.send(
      user,
      "mutation($email: String!) { inviteOperator(email: $email, role: VIEWER) { id status } }",
      { variables: { email } },
    );

  test("an invited account accepts with the mail's token", async () => {
    const invitee = await w.h.account();
    const sent = await invite(owner, invitee.email);
    expect(sent.data?.["inviteOperator"].status).toBe("PENDING");

    // The mail leaves after the answer.
    let token: string | undefined;
    for (let i = 0; i < 100 && !token; i++) {
      await Bun.sleep(10);
      token = /\/platform\/invitations\/accept#(\S+)/.exec(
        w.h.mailsTo(invitee.email).at(-1)?.text ?? "",
      )?.[1];
    }
    expect(token).toBeDefined();
    const accepted = await w.send(
      invitee,
      "mutation($token: String!) { acceptOperatorInvitation(token: $token) { role } }",
      { variables: { token } },
    );
    expect(accepted.data?.["acceptOperatorInvitation"].role).toBe("VIEWER");
  });

  test("only the caller's own operator is `isSelf`", async () => {
    const list = await w.send(admin, "{ operators { email isSelf } }");
    const own = (
      (list.data?.["operators"] ?? []) as { email: string; isSelf: boolean }[]
    ).filter((operator) => operator.isSelf);
    expect(own).toEqual([{ email: admin.email, isSelf: true }]);
  });

  test("managing operators asks for a recent sign-in", async () => {
    const stale = await w.operator("owner");
    w.h.clock.advance(24 * 60 * 60 * 1000);
    expect(w.codeOf(await invite(stale, w.h.email()))).toBe(
      "auth.errors.step-up-required",
    );
    w.h.confirm(stale);
    w.h.confirm(owner);
  });

  test("the last owner is neither demoted nor removed", async () => {
    const lone = await platformWorld();
    const only = await lone.operator("owner");
    const list = await lone.send(only, "{ operators { id } }");
    const id = list.data?.["operators"][0].id as string;
    for (const query of [
      "mutation($id: ID!) { changeOperatorRole(id: $id, role: ADMIN) { id } }",
      "mutation($id: ID!) { revokeOperator(id: $id) }",
    ]) {
      const result = await lone.send(only, query, { variables: { id } });
      expect(lone.codeOf(result)).toBe("platform.errors.last-owner");
    }
  });
});

test("no client app or MCP server reaches a console field", () => {
  const allowed = [
    ...Object.keys(clientFields["Query"] ?? {}),
    ...Object.keys(clientFields["Mutation"] ?? {}),
  ];
  expect(rootFields().filter((field) => allowed.includes(field))).toEqual([]);
  expect(
    Object.keys(clientFields).filter((type) =>
      /^(Operator|Platform)/.test(type),
    ),
  ).toEqual([]);
});
