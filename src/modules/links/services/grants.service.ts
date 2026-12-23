import { bindRawCache, defineRawCache, withLock } from "@softistx/redis";
import type { RedisClient } from "bun";
import { linkUnavailable } from "../links.errors";
import { GRANT_MAX_MS } from "../rules";
import { failClosed } from "../utils";

// What a link grant holds in Redis, under the hash of its 256 random bits: the
// link it opens, the token and password it was given for, and the end it can
// never pass. No token, password or grant is stored, only hashes.
export interface GrantRecord {
  workspaceId: string;
  linkId: string;
  tokenHash: string;
  stamp: string;
  until: number;
}

export interface LinkGrants {
  grant(grantHash: string): Promise<GrantRecord | null>;
  saveGrant(grantHash: string, record: GrantRecord, ttl: number): Promise<void>;
  // Whether this download mark was already counted.
  counted(mark: string): Promise<boolean>;
  // Runs `count` unless the mark was counted, one at a time for a mark; false
  // when `count` refused.
  countOnce(mark: string, count: () => Promise<boolean>): Promise<boolean>;
  // Which grant uploaded this key to a drop link, until it is registered.
  saveUpload(key: string, grantHash: string, ttl: number): Promise<void>;
  uploader(key: string): Promise<string | null>;
  forgetUpload(key: string): Promise<void>;
}

const COUNT_DEADLINE_MS = 5000;
// How long a concurrent read of the same file waits for the one counting it.
const COUNT_WAIT_MS = 4000;

export function createLinkGrants(client: RedisClient | undefined): LinkGrants {
  if (!client) {
    const closed = async (): Promise<never> => {
      throw linkUnavailable();
    };
    return {
      grant: closed,
      saveGrant: closed,
      counted: closed,
      countOnce: closed,
      saveUpload: closed,
      uploader: closed,
      forgetUpload: closed,
    };
  }
  const grants = bindRawCache(
    client,
    defineRawCache({ name: "storix.link-grant" }),
  );
  const marks = bindRawCache(
    client,
    defineRawCache({ name: "storix.link-download" }),
  );
  const uploads = bindRawCache(
    client,
    defineRawCache({ name: "storix.link-upload" }),
  );
  return {
    saveUpload: (key, grantHash, ttl) =>
      failClosed(() => uploads.set(key, grantHash, { ttlMs: ttl })),
    uploader: (key) => failClosed(async () => (await uploads.get(key)) ?? null),
    forgetUpload: (key) =>
      failClosed(async () => {
        await uploads.delete(key);
      }),
    grant: (grantHash) =>
      failClosed(async () => {
        const stored = await grants.get(grantHash);
        return stored ? (JSON.parse(stored) as GrantRecord) : null;
      }),
    saveGrant: (grantHash, record, ttl) =>
      failClosed(() =>
        grants.set(grantHash, JSON.stringify(record), { ttlMs: ttl }),
      ),
    counted: (mark) =>
      failClosed(async () => (await marks.get(mark)) !== undefined),
    countOnce: (mark, count) =>
      failClosed(
        () =>
          withLock(
            client,
            `storix.link-download-lock:${mark}`,
            async () => {
              if ((await marks.get(mark)) !== undefined) return true;
              if (!(await count())) return false;
              await marks.set(mark, "1", { ttlMs: GRANT_MAX_MS });
              return true;
            },
            { wait: COUNT_WAIT_MS },
          ),
        COUNT_DEADLINE_MS,
      ),
  };
}
