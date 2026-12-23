import type { ClavixMachine } from "@softistx/alxia-clavix/machine";
import type { ClavixWebhooks } from "@softistx/alxia-clavix/webhooks";
import {
  type Accounts,
  clavixLinksMongo,
  clavixProfiles,
  clavixProfileWebhooks,
  createClavixIdentity,
  type Identity,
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
}

// Who the server's requests are from: the identity provider when its settings
// are set (production requires them), else nobody can be verified.
export function environmentClavixProvider(
  accounts: Accounts,
  machine: ClavixMachine | undefined,
): ClavixProvider {
  if (!clavix || !machine) {
    return {
      authenticate: unconfiguredAuthenticate,
      client: unconfiguredAuthenticate,
      webhooks: undefined,
    };
  }
  const settings = clavix;
  const profiles = clavixProfiles({
    machine,
    store: clavixProfileStore(redis),
  });
  const { authenticate, client } = createClavixIdentity({
    apiScope: settings.scope,
    resource: (viewerOf) =>
      createClavixResource({
        settings,
        replay: clavixReplayStore(redis),
        viewerOf,
      }),
    accounts,
    links: clavixLinksMongo(core),
    profiles,
    clock: { now: () => new Date() },
  });
  return {
    authenticate,
    client,
    webhooks: clavixProfileWebhooks({
      secretFile: settings.webhookSecretFile,
      dedupe: clavixDedupeStore(redis),
      forget: profiles.forget,
    }),
  };
}
