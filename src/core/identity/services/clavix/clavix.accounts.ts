import {
  type ClavixAccountPorts,
  firstSignIn,
  type ResolvedAccount,
} from "./clavix.first-sign-in";
import type { ClavixLinkKey } from "./clavix.links";

export type { ClavixAccountPorts, ResolvedAccount };

// Which account a signed-in person is: their link, else what their first
// sign-in makes of them (clavix.first-sign-in.ts). Parallel first requests end
// on one account and one link: one run per person in this process, and across
// processes the directory and the links each keep one winner.
export function clavixAccounts(ports: ClavixAccountPorts) {
  const running = new Map<string, Promise<ResolvedAccount>>();

  return async ({
    issuer,
    subject,
  }: ClavixLinkKey): Promise<ResolvedAccount> => {
    const key = { issuer, subject };
    const linked = await ports.links.find(key);
    if (linked !== null) return { accountId: linked };

    const id = JSON.stringify(key);
    const pending =
      running.get(id) ??
      firstSignIn(ports, key).finally(() => running.delete(id));
    running.set(id, pending);
    return pending;
  };
}
