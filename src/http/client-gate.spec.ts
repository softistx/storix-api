import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import {
  buildSchema,
  getNamedType,
  isInterfaceType,
  isObjectType,
  parse,
} from "graphql";
import {
  type ClientScope,
  clientFields,
  clientScopes,
  type Rule,
} from "../core/clients";
import { refusedField } from "./client-gate";

const schema = buildSchema(
  await Bun.file(join(import.meta.dir, "../../schema.graphql")).text(),
  { assumeValidSDL: true },
);

// Every root field a client is refused. A new operation is in neither this list
// nor the allow-list, so the matrix below fails until it is classified.
const refusedRoots = {
  Query: [
    "auditEvents",
    "clientApps",
    "errorCatalogue",
    "invitationPreview",
    "invitations",
    "linkNodes",
    "members",
    "myWorkspaces",
    "notices",
    "notificationPreferences",
    "operatorInvitations",
    "operatorRole",
    "operators",
    "platformLog",
    "platformWorkspace",
    "platformWorkspaces",
    "recentFiles",
    "search",
    "shareLink",
    "sharedByMe",
    "sharedCounts",
    "sharedWithMe",
    "starred",
    "storage",
    "team",
    "teams",
    "trash",
    "version",
    "viewer",
    "workspace",
    "workspaceAi",
  ],
  Mutation: [
    "acceptInvitation",
    "acceptOperatorInvitation",
    "addDroppedFile",
    "changeGrant",
    "changeMemberRole",
    "changeOperatorRole",
    "createClientApp",
    "createPlatformWorkspace",
    "createTeam",
    "createWorkspace",
    "deleteFileVersion",
    "deleteTeam",
    "emptyTrash",
    "inviteOperator",
    "issueInvitation",
    "leaveWorkspace",
    "markNoticesRead",
    "openFile",
    "openShareLink",
    "purgeNodes",
    "removeMember",
    "renameTeam",
    "renameWorkspace",
    "resendInvitation",
    "resendOperatorInvitation",
    "restoreWorkspace",
    "revokeClientApp",
    "revokeInvitation",
    "revokeOperator",
    "revokeOperatorInvitation",
    "setStarred",
    "setTeamMembers",
    "setWorkspacePlan",
    "setWorkspaceQuota",
    "shareNode",
    "subscribePush",
    "suspendWorkspace",
    "unshareNode",
    "unsubscribePush",
    "updateClientApp",
    "updateNotificationPreferences",
    "updateTeam",
    "updateWorkspace",
    "updateWorkspaceSettings",
  ],
};

// Fields refused on the types a client does reach: they name people, or
// hold what an AI read in the file.
const refusedNested: Record<string, string[]> = {
  Node: ["grants", "owner", "starred"],
  Folder: ["grants", "owner", "starred"],
  File: ["aiDescription", "aiTags", "grants", "owner", "starred"],
};

const fieldsOf = (name: string) => {
  const type = schema.getType(name);
  if (!isObjectType(type) && !isInterfaceType(type)) return [];
  return Object.values(type.getFields());
};

const ruleOf = (type: string, field: string): Rule | undefined =>
  clientFields[type]?.[field];

const refuses = (
  query: string,
  scopes: readonly ClientScope[] = clientScopes,
) => refusedField(schema, parse(query), { scopes: [...scopes] });

describe("the allow-list of a machine client", () => {
  for (const root of ["Query", "Mutation"] as const) {
    test(`classifies every ${root} field, once`, () => {
      const allowed = Object.keys(clientFields[root] ?? {});
      const all = fieldsOf(root).map((f) => f.name);
      expect([...allowed, ...refusedRoots[root]].sort()).toEqual(all.sort());
    });
  }

  test("classifies every field of every type a client can reach", () => {
    const seen = new Set<string>();
    const queue = ["Query", "Mutation"];
    const unclassified: string[] = [];
    while (queue.length > 0) {
      const name = queue.pop() as string;
      for (const field of fieldsOf(name)) {
        if (ruleOf(name, field.name) === undefined) {
          if (name === "Query" || name === "Mutation") continue;
          if (refusedNested[name]?.includes(field.name)) continue;
          unclassified.push(`${name}.${field.name}`);
          continue;
        }
        const next = getNamedType(field.type);
        const types = isInterfaceType(next)
          ? [next, ...schema.getPossibleTypes(next)]
          : [next];
        for (const type of types) {
          if (fieldsOf(type.name).length === 0 || seen.has(type.name)) continue;
          seen.add(type.name);
          queue.push(type.name);
        }
      }
    }
    expect(unclassified).toEqual([]);
  });

  test("names no field the schema lacks", () => {
    for (const [type, rules] of Object.entries(clientFields)) {
      const names = fieldsOf(type).map((f) => f.name);
      for (const field of Object.keys(rules)) expect(names).toContain(field);
    }
  });

  // Every root field, under every scope alone and under none.
  for (const root of ["Query", "Mutation"] as const) {
    test(`gives each ${root} field to its own scope only`, () => {
      const operation = root.toLowerCase();
      for (const field of fieldsOf(root)) {
        const document = `${operation} { ${field.name} }`;
        const rule = ruleOf(root, field.name);
        for (const scope of clientScopes) {
          expect([
            field.name,
            scope,
            refuses(document, [scope]) === null,
          ]).toEqual([field.name, scope, rule === scope]);
        }
        expect(refuses(document, [])).toBe(`${root}.${field.name}`);
      }
    });
  }

  test("is not hidden by an alias, a second field, a fragment or a second operation", () => {
    for (const document of [
      "{ roots: viewer { id } }",
      "{ roots { id } viewer { id } }",
      "query A { roots { id } } query B { viewer { id } }",
      "{ ...F } fragment F on Query { viewer { id } }",
      "{ ... on Query { viewer { id } } }",
    ]) {
      expect(refuses(document)).toBe("Query.viewer");
    }
  });

  test("refuses the person data under what a client reads", () => {
    for (const [document, field] of [
      ["{ roots { owner { id } } }", "Node.owner"],
      ["{ roots { grants { __typename } } }", "Node.grants"],
      ["{ roots { ... on File { owner { id } } } }", "File.owner"],
      [
        '{ node(id: "1") { ...F } } fragment F on Folder { grants { __typename } }',
        "Folder.grants",
      ],
      ["{ roots { starred } }", "Node.starred"],
    ] as const) {
      expect(refuses(document)).toBe(field);
    }
  });

  test("refuses introspection, and lets __typename through", () => {
    expect(refuses("{ __schema { types { name } } }")).not.toBeNull();
    expect(refuses('{ __type(name: "Query") { name } }')).not.toBeNull();
    expect(refuses("{ __typename roots { __typename id } }")).toBeNull();
  });

  test("needs SHARES_WRITE for the links of a node", () => {
    const document = "{ roots { links { id } } }";
    expect(refuses(document, ["FILES_READ"])).toBe("Node.links");
    expect(refuses(document, ["FILES_READ", "SHARES_WRITE"])).toBeNull();
  });
});
