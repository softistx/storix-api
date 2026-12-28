import {
  type AccountKey,
  actorOf,
  type Invitation,
  type LogEntry,
  type Operator,
  type Role,
} from "@softistx/alxia-operators";
import type { Principal } from "@/core/identity";

// The account of the platform: the provider's issuer and subject, never the
// API's own account id.
export const accountKeyOf = ({ issuer, subject }: Principal): AccountKey => ({
  issuer,
  subject,
});

export const logActorOf = (principal: Principal): string =>
  actorOf(accountKeyOf(principal));

type ApiRole = Uppercase<Role>;

export const apiRoleOf = (role: Role): ApiRole => role.toUpperCase() as ApiRole;

export const roleOfApi = (role: ApiRole): Role => role.toLowerCase() as Role;

export const operatorView = (operator: Operator) => ({
  id: operator.id,
  email: operator.email,
  name: operator.name,
  role: apiRoleOf(operator.role),
  createdAt: operator.createdAt,
  // The identity, which the schema never shows: `isSelf` compares it.
  issuer: operator.issuer,
  subject: operator.subject,
});

export type OperatorView = ReturnType<typeof operatorView>;

export const invitationView = (invitation: Invitation) => ({
  id: invitation.id,
  email: invitation.email,
  role: apiRoleOf(invitation.role),
  status: invitation.status.toUpperCase() as Uppercase<Invitation["status"]>,
  sentAt: invitation.sentAt,
  expiresAt: invitation.expiresAt,
});

export const logEntryView = (entry: LogEntry) => ({
  ...entry,
  role: entry.role === null ? null : apiRoleOf(entry.role),
});

export type LogEntryView = ReturnType<typeof logEntryView>;

// Each operator under the name the log gives it.
export const operatorsByActor = (operators: readonly Operator[]) =>
  new Map(operators.map((operator) => [actorOf(operator), operator]));
