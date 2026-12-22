// The identity surface: the port, its types and the module. Everything else in
// this folder is private; janus is imported only here and in src/config/auth.ts.
// The provider adapter (createClavixIdentity) is chosen by specs only so far.

export {
  type ClavixWebhooks,
  clavixWebhookRoute,
} from "@softistx/alxia-clavix/webhooks";
export type {
  Account,
  Identity,
  InvitationAction,
  InvitationHooks,
  InvitationResolverMap,
  Locale,
  Principal,
  SecondFactorStatus,
  SignInResult,
  StepUpChallenge,
} from "./identity.port";
export { identityModule } from "./module";
export {
  type ClavixAccountPorts,
  clavixAccounts,
  type ResolvedAccount,
} from "./services/clavix/clavix.accounts";
export {
  type ClavixLinks,
  clavixLinksMongo,
} from "./services/clavix/clavix.links";
export {
  type ClavixProfiles,
  clavixProfiles,
  memoryProfileStore,
  PROFILE_TTL_SECONDS,
  type ProfileStore,
  redisProfileStore,
} from "./services/clavix/clavix.profiles";
export {
  type ClavixProfileWebhooks,
  clavixProfileWebhooks,
} from "./services/clavix/clavix.webhooks";
export {
  type ClavixIdentityOptions,
  createClavixIdentity,
  type ProviderIdentity,
} from "./services/identity.clavix";
export {
  createJanusIdentity,
  type IdentityOptions,
} from "./services/identity.janus";
export { invitationTypeDefs } from "./services/invitations/invitations.typedefs";
export type { Accepted, Accounts } from "./services/janus/janus.accounts";
export { API_KEY_PREFIX } from "./services/janus/janus.accounts";
export { requireSession, requireViewer } from "./utils";
