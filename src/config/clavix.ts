import {
  type ClavixPrincipal,
  clavixResource,
  memoryDpopReplayStore,
} from "@softistx/alxia-clavix";
import {
  CLAVIX_MACHINE_SCOPE,
  clavixMachine,
} from "@softistx/alxia-clavix/machine";
import { memoryDedupeStore } from "@softistx/alxia-clavix/webhooks";
import {
  redisDpopReplayStore,
  redisWebhookDedupeStore,
} from "@softistx/alxia-redis";
import type { RedisClient } from "bun";
import { INTEGRATION_SCOPE } from "@/core/clients";
import {
  memoryProfileStore,
  redisProfileStore,
} from "@/core/identity/services/clavix/clavix.profiles";
import type { ClavixSettings } from "./clavix.settings";
import { clavix } from "./env";

// The API as a resource server of the identity provider: it verifies access
// tokens bound to the caller's key (DPoP), and refuses an unbound one.

// Where the accepted proofs are remembered, so none is used twice: Redis,
// shared by every instance; in this process only without it (development).
export const clavixReplayStore = (client: RedisClient | undefined) =>
  client
    ? redisDpopReplayStore(client, { name: "storix:dpop" })
    : memoryDpopReplayStore();

// The webhook deliveries already handled, and the profiles read from the
// provider: in Redis, shared by every instance, else in this process.
export const clavixDedupeStore = (client: RedisClient | undefined) =>
  client
    ? redisWebhookDedupeStore(client, { name: "storix:clavix-webhooks" })
    : memoryDedupeStore();

export const clavixProfileStore = (client: RedisClient | undefined) =>
  client
    ? redisProfileStore(client, { name: "storix:clavix-profile" })
    : memoryProfileStore();

type ResourceOptions<Viewer> = {
  settings: ClavixSettings;
  replay: ReturnType<typeof clavixReplayStore>;
  // The API's viewer for a verified token; null refuses it (401).
  viewerOf: (
    principal: ClavixPrincipal,
  ) => Viewer | null | Promise<Viewer | null>;
  // Told why a request answered 503.
  onError?: (error: unknown) => void;
};

export function createClavixResource<Viewer>({
  settings,
  replay,
  viewerOf,
  onError = (error) => console.error("identity provider unavailable", error),
}: ResourceOptions<Viewer>) {
  return clavixResource<Viewer>({
    issuer: settings.issuer,
    audience: settings.audience,
    origin: settings.origin,
    // Every scope the API accepts; a token needs one of them. Which one a
    // person or a machine must carry is checked by the viewer.
    scope: [settings.scope, INTEGRATION_SCOPE],
    replay,
    requireDpop: true,
    viewerOf,
    onError,
  });
}

// The client of the provider's users API. It asks for both scopes: a token
// with the write scope alone may not read a user, and every request reads the
// caller's profile.
export const clavixMachineOf = (
  settings: ClavixSettings,
  send: typeof fetch = fetch,
) =>
  clavixMachine({
    issuer: settings.issuer,
    clientId: settings.machineClientId,
    clientSecretFile: settings.machineSecretFile,
    scope: CLAVIX_MACHINE_SCOPE,
    fetch: send,
  });

// The server's; undefined while the settings are absent.
export const environmentClavixMachine = () => clavix && clavixMachineOf(clavix);
