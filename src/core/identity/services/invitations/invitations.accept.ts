import {
  type Clock,
  InvitationInvalidError,
  type InvitationRecord,
  type InvitationStore,
  StoreConflict,
  StoreFailure,
} from "@softistx/janus";
import { fail } from "@/i18n/fail";
import type { AcceptedInvitation, Principal } from "../../identity.port";
import type { Accepted, Accounts } from "../janus/janus.accounts";
import { emailUnverified, unavailable } from "../janus/janus.errors";

type Ports = {
  accounts: Accounts;
  store: InvitationStore;
  clock: Clock;
  onAccepted: (accepted: Accepted) => Promise<void>;
};

const REASONS = {
  expired: "invitations.errors.expired",
  accepted: "invitations.errors.already-accepted",
  revoked: "invitations.errors.revoked",
  unknown: "invitations.errors.invalid",
} as const;

// An invitation is accepted by the person signed in with its address. The code
// is read by janus; the claim is the record's version, so of two concurrent
// accepts one wins. A join that fails gives the claim back.
export function invitationAccept(ports: Ports) {
  const { accounts, store, clock, onAccepted } = ports;

  // The pending record the code names. Previewed again after the read: the
  // code is still the current one of the record read.
  async function pendingOf(code: string): Promise<InvitationRecord> {
    const { id } = await accounts.invitations.preview(code);
    const record = await store.findInvitation(id);
    await accounts.invitations.preview(code);
    if (!record) throw fail(REASONS.unknown, { status: 400 });
    return record;
  }

  async function claim(record: InvitationRecord, accountId: string) {
    const now = clock.now();
    try {
      const claimed = await store.updateInvitation(record.id, record.version, {
        updatedAt: now,
        status: "accepted",
        acceptedAt: now,
        acceptedBy: accountId,
      });
      if (!claimed) throw fail(REASONS.unknown, { status: 400 });
      return claimed;
    } catch (error) {
      if (error instanceof StoreConflict) {
        throw fail(REASONS.accepted, { status: 400 });
      }
      throw error;
    }
  }

  async function release(claimed: InvitationRecord) {
    try {
      await store.updateInvitation(claimed.id, claimed.version, {
        updatedAt: clock.now(),
        status: "pending",
        acceptedBy: null,
        acceptedAt: null,
      });
    } catch (error) {
      console.error(`invitation ${claimed.id} stays accepted`, error);
    }
  }

  async function accept(
    principal: Principal,
    code: string,
  ): Promise<AcceptedInvitation> {
    const record = await pendingOf(code);
    if (!principal.emailVerified) throw emailUnverified();
    if (principal.email.toLowerCase() !== record.email.toLowerCase()) {
      throw fail("invitations.errors.wrong-address", { status: 403 });
    }
    const claimed = await claim(record, principal.accountId);
    const { id, scope, email, name, role, invitedBy } = claimed;
    try {
      await onAccepted({
        scope,
        role,
        accountId: principal.accountId,
        invitedBy,
      } as Accepted);
    } catch (error) {
      await release(claimed);
      throw error;
    }
    return { id, scope, email, name, role };
  }

  return async (principal: Principal, code: string) => {
    try {
      return await accept(principal, code);
    } catch (error) {
      if (error instanceof InvitationInvalidError) {
        const reason = error.reason as keyof typeof REASONS;
        throw fail(REASONS[reason] ?? REASONS.unknown, { status: 400 });
      }
      if (error instanceof StoreFailure) throw unavailable();
      throw error;
    }
  };
}
