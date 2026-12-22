import {
  type ClavixPrincipal,
  clavixResource,
  memoryDpopReplayStore,
} from "@softistx/alxia-clavix";
import { clavixMachine } from "@softistx/alxia-clavix/machine";
import { memoryDedupeStore } from "@softistx/alxia-clavix/webhooks";
import {
  redisDpopReplayStore,
  redisWebhookDedupeStore,
} from "@softistx/alxia-redis";
import type { RedisClient } from "bun";
import { isKeyBound } from "@/core/identity/services/clavix/clavix.principal";
import {
  memoryProfileStore,
  redisProfileStore,
} from "@/core/identity/services/clavix/clavix.profiles";
import type { ClavixSettings } from "./clavix.settings";
import { clavix } from "./env";
import { redis } from "./redis";

// The API as a resource server of the identity provider: it verifies access
// tokens bound to the caller's key (DPoP). Nothing serves it yet.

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
    // Every scope the API accepts; a token needs one of them.
    scope: [settings.scope],
    replay,
    // Temporary, until alxia#1151: the guard has no option to refuse an
    // unbound (Bearer) token.
    viewerOf: (principal) =>
      isKeyBound(principal) ? viewerOf(principal) : null,
    onError,
  });
}

// The client of the provider's users API; undefined while the settings are
// absent.
export const environmentClavixMachine = () =>
  clavix &&
  clavixMachine({
    issuer: clavix.issuer,
    clientId: clavix.machineClientId,
    clientSecretFile: clavix.machineSecretFile,
  });

// The resource of this environment; undefined while the settings are absent.
export const environmentClavixResource = <Viewer>(
  viewerOf: ResourceOptions<Viewer>["viewerOf"],
) =>
  clavix &&
  createClavixResource({
    settings: clavix,
    replay: clavixReplayStore(redis),
    viewerOf,
  });
