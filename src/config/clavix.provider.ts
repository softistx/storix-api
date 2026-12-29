import type { ClavixMachine } from "@softistx/alxia-clavix/machine";
import type { ClavixWebhooks } from "@softistx/alxia-clavix/webhooks";
import {
  type AccountPictures,
  type Accounts,
  clavixLinksMongo,
  clavixPictures,
  clavixProfiles,
  clavixProfileWebhooks,
  createClavixIdentity,
  type Identity,
  noPictures,
  unconfiguredAuthenticate,
} from "@/core/identity";
import {
  clavixDedupeStore,
  clavixProfileStore,
  clavixReplayStore,
  createClavixResource,
} from "./clavix";
import { core } from "./db";
import { clavix } from "./env";
import { redis } from "./redis";

export interface ClavixProvider {
  authenticate: Identity["authenticate"];
  // The machine client a request is from, if it is one.
  client: Identity["client"];
  // POST /webhooks/clavix; undefined while the settings are absent.
  webhooks: ClavixWebhooks | undefined;
  // The accounts' pictures at the provider; none while the settings are absent.
  pictures: AccountPictures;
}

// Who the server's requests are from: the identity provider when its settings
// are set (production requires them), else nobody can be verified.
export function environmentClavixProvider(
  accounts: Accounts,
  machine: ClavixMachine | undefined,
  directory: Pick<Identity["accounts"], "byIds">,
): ClavixProvider {
  if (!clavix || !machine) {
    return {
      authenticate: unconfiguredAuthenticate,
      client: unconfiguredAuthenticate,
      webhooks: undefined,
      pictures: noPictures,
    };
  }
  const settings = clavix;
  const profiles = clavixProfiles({
    machine,
    store: clavixProfileStore(redis),
  });
  const links = clavixLinksMongo(core);
  const { authenticate, client } = createClavixIdentity({
    apiScope: settings.scope,
    resource: (viewerOf) =>
      createClavixResource({
        settings,
        replay: clavixReplayStore(redis),
        viewerOf,
      }),
    accounts,
    links,
    profiles,
    clock: { now: () => new Date() },
  });
  return {
    authenticate,
    client,
    pictures: clavixPictures({
      issuer: settings.issuer,
      accounts: directory,
      links,
      profiles,
    }),
    webhooks: clavixProfileWebhooks({
      secretFile: settings.webhookSecretFile,
      dedupe: clavixDedupeStore(redis),
      forget: profiles.forget,
    }),
  };
}
