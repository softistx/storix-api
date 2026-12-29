import type { Role } from "@softistx/alxia-operators";
import { connection } from "@/config/db";
import { createPlatformOperators } from "@/config/operators";
import type { ClavixLinks } from "@/core/identity";
import { SPEC_ISSUER, specSubject } from "@/core/identity/identity.harness";
import type { PlatformOperators } from "@/core/platform";
import { world } from "./workspaces.harness";

// The specs' provider links every account to `sub-<accountId>`.
export const specLinks: ClavixLinks = {
  find: async ({ issuer, subject }) =>
    issuer === SPEC_ISSUER && subject.startsWith("sub-")
      ? subject.slice("sub-".length)
      : null,
  subjectsOf: async (issuer, accountId) =>
    issuer === SPEC_ISSUER ? [specSubject(accountId)] : [],
  subjectsOfAccounts: async (issuer, accountIds) =>
    new Map(
      issuer === SPEC_ISSUER
        ? accountIds.map((id) => [id, [specSubject(id)]])
        : [],
    ),
  accountsOfSubjects: async (issuer, subjects) =>
    new Map(
      issuer === SPEC_ISSUER
        ? subjects
            .filter((subject) => subject.startsWith("sub-"))
            .map((subject) => [subject, subject.slice("sub-".length)])
        : [],
    ),
  addressSubjectOf: async () => null,
  remove: async () => undefined,
  add: async (_, accountId) => accountId,
};

// The workspaces world plus operators over a database of their own, so no spec
// sees another's owners or log.
export async function platformWorld(options: Parameters<typeof world>[0] = {}) {
  const db = connection.client.db(`operators_spec_${crypto.randomUUID()}`);
  let built: PlatformOperators | undefined;
  const w = await world({
    ...options,
    operators: ({ identity, mailer, clock }) => {
      built = createPlatformOperators({
        client: connection.client,
        db,
        accounts: identity.accounts,
        links: specLinks,
        issuer: SPEC_ISSUER,
        mailer,
        translations: undefined,
        uiOrigin: "https://storix.test",
        mailFrom: "noreply@storix.test",
        background: (task) => task(),
        clock: () => clock.now(),
      });
      return built;
    },
  });
  if (!built) throw new Error("no operators were built");
  const operators = built;
  await operators.prepare();
  await operators.log.prepare();

  // A new account that is an operator.
  async function operator(role: Role) {
    const user = await w.h.account();
    await operators.grant({ email: user.email, role });
    return user;
  }

  return { ...w, db, operators, operator };
}
