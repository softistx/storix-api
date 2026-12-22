import {
  type ClavixPrincipal,
  clavixResource,
  memoryDpopReplayStore,
} from "@softistx/alxia-clavix";
import { redisDpopReplayStore } from "@softistx/alxia-redis";
import type { RedisClient } from "bun";
import { isKeyBound } from "@/core/identity/services/clavix/clavix.principal";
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
    viewerOf: (principal) =>
      isKeyBound(principal) ? viewerOf(principal) : null,
    onError,
  });
}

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
