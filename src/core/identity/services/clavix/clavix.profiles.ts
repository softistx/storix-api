import type {
  ClavixMachine,
  ClavixTenantUser,
} from "@softistx/alxia-clavix/machine";
import { bindCache, defineCache } from "@softistx/redis";
import type { RedisClient } from "bun";
import { z } from "zod";

// What the provider says of a person now (name, photo, address, whether they
// are active), read through its machine API and kept for a short time: the API
// stores no copy of it. A webhook drops the entry of a person who changed.

export const PROFILE_TTL_SECONDS = 60;

const stored = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  emailVerified: z.boolean(),
  active: z.boolean(),
  createdAt: z.coerce.date(),
  givenName: z.string().nullable(),
  familyName: z.string().nullable(),
  locale: z.string().nullable(),
  picture: z.string().nullable(),
});

export interface ProfileStore {
  get(subject: string): Promise<ClavixTenantUser | undefined>;
  set(subject: string, user: ClavixTenantUser): Promise<void>;
  delete(subject: string): Promise<void>;
}

// In this process only: specs, and a single instance without Redis.
export function memoryProfileStore(now: () => number = Date.now): ProfileStore {
  const entries = new Map<string, { user: ClavixTenantUser; until: number }>();
  return {
    async get(subject) {
      const entry = entries.get(subject);
      if (entry && entry.until > now()) return entry.user;
      entries.delete(subject);
      return undefined;
    },
    async set(subject, user) {
      entries.set(subject, { user, until: now() + PROFILE_TTL_SECONDS * 1000 });
    },
    async delete(subject) {
      entries.delete(subject);
    },
  };
}

// Shared by every instance, so one webhook delivery drops the entry for all.
export function redisProfileStore(
  client: RedisClient,
  { name }: { name: string },
): ProfileStore {
  const cache = bindCache(
    client,
    defineCache({
      name,
      key: (subject: string) => subject,
      ttl: PROFILE_TTL_SECONDS,
      schema: stored,
    }),
  );
  return {
    get: (subject) => cache.get(subject),
    set: (subject, user) => cache.set(subject, user),
    async delete(subject) {
      await cache.delete(subject);
    },
  };
}

export type ClavixProfiles = ReturnType<typeof clavixProfiles>;

// A person the provider does not know is not kept: they are asked for again.
// A read that a `forget` overtook is not kept either, in this process: an
// instance that did not get the webhook may keep the old profile until its
// time runs out (PROFILE_TTL_SECONDS).
export function clavixProfiles({
  machine,
  store,
}: {
  machine: Pick<ClavixMachine, "user">;
  store: ProfileStore;
}) {
  // The latest read in flight of each subject; `forget` drops it.
  const reading = new Map<string, symbol>();
  return {
    async user(subject: string): Promise<ClavixTenantUser | null> {
      const kept = await store.get(subject);
      if (kept) return kept;
      const read = Symbol();
      reading.set(subject, read);
      let user: ClavixTenantUser | null;
      let latest = false;
      try {
        user = await machine.user({ id: subject });
      } finally {
        latest = reading.get(subject) === read;
        if (latest) reading.delete(subject);
      }
      if (latest && user) await store.set(subject, user);
      return user;
    },
    forget(subject: string): Promise<void> {
      reading.delete(subject);
      return store.delete(subject);
    },
  };
}
