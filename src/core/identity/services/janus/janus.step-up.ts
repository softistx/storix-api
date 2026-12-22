import { assertFresh as janusAssertFresh } from "@softistx/janus";
import { FRESH_FOR_MS, type Principal } from "../../identity.port";
import { stepUpRequired } from "./janus.errors";
import type { Deps } from "./janus.shared";

// Refuses (403 `auth.errors.step-up-required`) a principal who proved who they
// are `maxAgeMs` ago or more, or with no date.
export function assertFresh(
  deps: Pick<Deps, "clock">,
  principal: Principal,
  maxAgeMs = FRESH_FOR_MS,
) {
  if (principal.authenticatedAt === null) throw stepUpRequired();
  try {
    janusAssertFresh(
      {
        authenticatedAt: principal.authenticatedAt,
        userId: principal.accountId,
      },
      maxAgeMs,
      deps.clock,
    );
  } catch (error) {
    void error;
    throw stepUpRequired();
  }
}
