import {
  bindPresence,
  bindRawCache,
  definePresence,
  defineRawCache,
} from "@softistx/redis";
import type { RedisClient } from "bun";
import { z } from "zod";
import { tokensUnavailable } from "@/core/clients";
import type { TokenRecord } from "../tokens.rules";
import { failClosed } from "../utils";

// The scoped tokens in Redis (plan §3.7), under the hash of their random bits:
// no token is stored. Each binding has the set `tokens:<bindingId>` of its live
// hashes, which revocation reads. Without Redis, or when it errs or is late,
// every call refuses (503).
export interface TokenStore {
  save(hash: string, record: TokenRecord, ttlMs: number): Promise<void>;
  find(hash: string): Promise<TokenRecord | null>;
  drop(hash: string, bindingId: string): Promise<void>;
  // Every token of the binding, or those minted for one of `origins`.
  dropAll(bindingId: string, origins?: readonly string[]): Promise<void>;
}

// A set entry is kept a little past its token, so that no record is ever
// without one.
const MARGIN_MS = 5000;
const DROP_ALL_DEADLINE_MS = 5000;

export function createTokenStore(client: RedisClient | undefined): TokenStore {
  if (!client) {
    const closed = async (): Promise<never> => {
      throw tokensUnavailable();
    };
    return { save: closed, find: closed, drop: closed, dropAll: closed };
  }
  const records = bindRawCache(
    client,
    defineRawCache({ name: "storix.token" }),
  );
  // Atomic scripts that prune the lapsed members on each call and expire the
  // key with its latest member.
  const sets = bindPresence(
    client,
    definePresence({
      name: "storix.tokens",
      key: (params: { bindingId: string }) => params.bindingId,
      ttl: "1h",
      schema: z.object({}),
    }),
  );
  const find = async (hash: string) => {
    const stored = await records.get(hash);
    return stored ? (JSON.parse(stored) as TokenRecord) : null;
  };
  const drop = async (hash: string, bindingId: string) => {
    await records.delete(hash);
    await sets.leave({ bindingId }, hash);
  };
  return {
    // The set first: a record that cannot be found by revocation never exists.
    save: (hash, record, ttlMs) =>
      failClosed(async () => {
        const { bindingId } = record;
        await sets.join({ bindingId }, hash, {}, { ttl: ttlMs + MARGIN_MS });
        await records.set(hash, JSON.stringify(record), { ttlMs });
      }),
    find: (hash) => failClosed(() => find(hash)),
    drop: (hash, bindingId) => failClosed(() => drop(hash, bindingId)),
    dropAll: (bindingId, origins) =>
      failClosed(async () => {
        const members = await sets.list({ bindingId });
        await Promise.all(
          members.map(async ({ member }) => {
            if (origins) {
              const record = await find(member);
              if (record && !origins.includes(record.origin)) return;
            }
            await drop(member, bindingId);
          }),
        );
      }, DROP_ALL_DEADLINE_MS),
  };
}
