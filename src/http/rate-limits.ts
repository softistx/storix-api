import { bindRateLimit, defineRateLimit } from "@softistx/redis";
import type { RedisClient } from "bun";
import { GraphQLError } from "graphql";
import { tokensUnavailable } from "@/core/clients";
import { rateLimited } from "../i18n/fail";

// The longest a check may take before the request goes through unchecked.
export const CHECK_TIMEOUT_MS = 750;

// One window of attempts: `limit` per `per` milliseconds.
export interface Window {
  limit: number;
  per: number;
}

export interface LimitsConfig {
  workspaceCreate: Window;
  invitationSend: Window;
  invitationCode: Window;
  clientRequest: Window;
  publicAddress: Window;
  publicToken: Window;
}

// The per-address limits of the operations anyone may call. Each takes the
// client address (`ctx.ip`) and refuses 429 `auth.errors.rate-limited` past its
// window, with the seconds to wait in `extensions.retryAfter`.
export interface Limits {
  workspaceCreate(ip: string | undefined): Promise<void>;
  // Per inviter (an account id): the invitations a person sends, each a mail.
  invitationSend(inviter: string | undefined): Promise<void>;
  // Per client address: the previews and accepts of an invitation code, open
  // to whoever holds one.
  invitationCode(ip: string | undefined): Promise<void>;
  // Per machine client (its client id): the requests it makes, in every
  // workspace together.
  clientRequest(clientId: string): Promise<void>;
  // The public surface, per client address and per scoped token (its hash).
  // Unlike the others, a counter that cannot be read refuses the request (503).
  publicAddress(ip: string | undefined): Promise<void>;
  publicToken(tokenHash: string): Promise<void>;
}

const unlimited: Limits = {
  workspaceCreate: async () => undefined,
  invitationSend: async () => undefined,
  invitationCode: async () => undefined,
  clientRequest: async () => undefined,
  publicAddress: async () => undefined,
  publicToken: async () => undefined,
};

// The limits over Redis (`@softistx/redis`, one bucket per address and
// operation). Without a client (REDIS_URL unset, development) nothing is
// limited. A Redis that cannot answer lets the request through, logged: the
// product must not stop because the counter is down. A Redis that answers
// slowly is cut at
// `CHECK_TIMEOUT_MS`; a request with no address is not limited (logged once).
export function createLimits(
  client: RedisClient | undefined,
  config: LimitsConfig,
): Limits {
  if (!client) return unlimited;
  let noAddressLogged = false;
  // `closed` refuses when the counter cannot be read, instead of letting by.
  const guard = (name: string, window: Window, closed = false) => {
    const bound = bindRateLimit(
      client,
      defineRateLimit({
        name: `storix.${name}`,
        key: (params: { ip: string }) => params.ip,
        ...window,
      }),
    );
    return async (ip: string | undefined) => {
      if (!ip) {
        if (!noAddressLogged) {
          noAddressLogged = true;
          console.error(
            "storix-api: a request without a client address is not rate limited",
          );
        }
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await Promise.race([
          bound.consume({ ip }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`no answer in ${CHECK_TIMEOUT_MS} ms`)),
              CHECK_TIMEOUT_MS,
            );
          }),
        ]);
        if (!result.allowed) {
          throw rateLimited(Math.max(1, Math.ceil(result.retryAfter / 1000)));
        }
      } catch (error) {
        if (error instanceof GraphQLError) throw error;
        console.error(
          `storix-api: the ${name} rate limit could not be checked: ${error instanceof Error ? error.message : error}`,
        );
        if (closed) throw tokensUnavailable();
      } finally {
        clearTimeout(timer);
      }
    };
  };
  return {
    workspaceCreate: guard("workspace-create", config.workspaceCreate),
    invitationSend: guard("invitation-send", config.invitationSend),
    invitationCode: guard("invitation-code", config.invitationCode),
    clientRequest: guard("client-request", config.clientRequest),
    publicAddress: guard("public-address", config.publicAddress, true),
    publicToken: guard("public-token", config.publicToken, true),
  };
}
