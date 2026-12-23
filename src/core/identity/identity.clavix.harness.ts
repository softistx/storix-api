import { createHmac } from "node:crypto";
import { memoryDpopReplayStore } from "@softistx/alxia-clavix";
import { memoryDedupeStore } from "@softistx/alxia-clavix/webhooks";
import { graphqlClient } from "@softistx/alxia-graphql/testing";
import type { MediaBucket } from "@softistx/alxia-media";
import { fixedClock } from "@softistx/janus";
import { mintWebhookSecret } from "@softistx/janus-webhooks";
import { createApp } from "@/app";
import { createClavixResource } from "@/config/clavix";
import { API, localIssuer, settingsFor } from "@/config/clavix.harness";
import { clientHeader } from "@/http/csrf";
import { harness } from "./identity.harness";
import { clavixAccountsHarness } from "./services/clavix/clavix.accounts.harness";
import {
  clavixProfiles,
  memoryProfileStore,
} from "./services/clavix/clavix.profiles";
import { clavixProfileWebhooks } from "./services/clavix/clavix.webhooks";
import { createClavixIdentity } from "./services/identity.clavix";

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

// A fake provider: the local issuer for the tokens, the users of its machine
// API, and signed webhook deliveries.
export async function fakeClavix(
  // Where the accepted proofs are remembered.
  replay: Parameters<
    typeof createClavixResource
  >[0]["replay"] = memoryDpopReplayStore(),
) {
  const issuer = await localIssuer();
  const store = await clavixAccountsHarness();
  const clock = fixedClock(new Date());
  const secret = mintWebhookSecret();
  const asked: string[] = [];
  // The provider's users API, down on demand.
  const usersApi = { down: false };
  const profiles = clavixProfiles({
    machine: {
      user: async (by) => {
        if (usersApi.down) throw new Error("the users API is down");
        if (!("id" in by)) return null;
        asked.push(by.id);
        return store.users.get(by.id) ?? null;
      },
    },
    store: memoryProfileStore(),
  });
  const identity = createClavixIdentity({
    apiScope: "storix:api",
    resource: (viewerOf) =>
      createClavixResource({
        settings: settingsFor(issuer.issuer),
        replay,
        viewerOf,
        onError: () => undefined,
      }),
    accounts: store.accounts,
    links: store.links,
    profiles,
    clock,
  });
  const logs: string[] = [];
  const webhooks = clavixProfileWebhooks({
    secret,
    dedupe: memoryDedupeStore(),
    forget: profiles.forget,
    onLog: (message) => logs.push(message),
  });

  // The headers of a request made with a token bound to the client's key.
  async function signedIn(
    url: string,
    method: string,
    claims: Record<string, unknown> = {},
  ): Promise<Record<string, string>> {
    const token = await issuer.token(claims);
    return {
      authorization: `DPoP ${token}`,
      dpop: await issuer.proof(token, url, method),
    };
  }

  const request = async (claims: Record<string, unknown> = {}) =>
    new Request(`${API}/graphql`, {
      method: "POST",
      headers: await signedIn(`${API}/graphql`, "POST", claims),
    });

  // The app serving the provider's identity: the rest of the port is the
  // directory's.
  async function app() {
    const base = await harness();
    const served = createApp({
      identity: { ...base.identity, ...identity },
      mailer: base.mailer,
      webhooks,
      // The guard answers before the bucket is read.
      media: { bucket: {} as MediaBucket },
    });
    const client = graphqlClient(served, {
      headers: { [clientHeader]: "spec" },
    });
    return { served, client };
  }

  // A delivery as the provider signs it.
  function delivery(
    type: string,
    subject: string,
    {
      id = crypto.randomUUID(),
      signedWith = secret,
      at = new Date(),
    }: { id?: string; signedWith?: string; at?: Date } = {},
  ) {
    const body = JSON.stringify({
      type,
      timestamp: at.toISOString(),
      data: { userId: subject },
    });
    const key = Buffer.from(signedWith.slice("whsec_".length), "base64");
    const stamp = seconds(at);
    const mac = createHmac("sha256", key)
      .update(`${id}.${stamp}.${body}`)
      .digest("base64");
    return new Request(`${API}/webhooks/clavix`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-id": id,
        "webhook-timestamp": String(stamp),
        "webhook-signature": `v1,${mac}`,
      },
      body,
    });
  }

  return {
    ...store,
    issuer,
    clock,
    identity,
    profiles,
    webhooks,
    asked,
    usersApi,
    logs,
    signedIn,
    request,
    app,
    delivery,
    // The claims of a sign-in made `minutes` ago.
    signedInAgo: (minutes: number) => ({
      auth_time: seconds(clock.now()) - minutes * 60,
    }),
    stop: () => issuer.stop(),
  };
}
