import type { Clock, InvitationStore } from "@softistx/janus";

const PAGE = 100;

// The addresses of a scope's pending invitations that have not lapsed.
export function pendingAddresses(store: InvitationStore, clock: Clock) {
  return async (scope: string): Promise<string[]> => {
    const addresses: string[] = [];
    let after: string | null = null;
    do {
      const page = await store.listScopeInvitations(scope, {
        status: "pending",
        first: PAGE,
        after,
        lapsed: { mode: "exclude", now: clock.now() },
      });
      addresses.push(...page.items.map((invitation) => invitation.email));
      after = page.nextCursor;
    } while (after !== null);
    return addresses;
  };
}
