// The identity surface: the port, its types and the module. Everything else in
// this folder is private; janus is imported only here and in src/config/auth.ts.
// Requests are authenticated by the provider adapter (createClavixIdentity);
// janus keeps the directory of accounts and the invitations.

// The digest the schema says as `pictureVersion`.
export { pictureVersionOf } from "@softistx/alxia-clavix/picture";
export {
  CLAVIX_WEBHOOK_PATH,
  type ClavixWebhooks,
  clavixWebhookRoute,
} from "@softistx/alxia-clavix/webhooks";
export { pictureVersionOfAccount } from "./data-loaders/picture-version.data-loader";
export type {
  Account,
  Identity,
  InvitationAction,
  InvitationHooks,
  InvitationResolverMap,
  Locale,
  Principal,
} from "./identity.port";
export { identityModule } from "./module";
export type { AccountPictures } from "./pictures.port";
export {
  type ClavixAccountPorts,
  clavixAccounts,
  type ResolvedAccount,
} from "./services/clavix/clavix.accounts";
export {
  type ClavixLinks,
  clavixLinksMongo,
} from "./services/clavix/clavix.links";
export { accountPictureHandlerRoute } from "./services/clavix/clavix.picture-route";
export {
  clavixPictures,
  noPictures,
} from "./services/clavix/clavix.pictures";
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
  unconfiguredAuthenticate,
} from "./services/identity.clavix";
export {
  createJanusDirectory,
  type IdentityOptions,
} from "./services/identity.janus";
export { invitationTypeDefs } from "./services/invitations/invitations.typedefs";
export type { Accepted, Accounts } from "./services/janus/janus.accounts";
export { requireSession } from "./utils";
