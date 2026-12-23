import {
  type Clock,
  type InvitationRecord,
  type InvitationStore,
  StoreConflict,
} from "@softistx/janus";
import { fail } from "@/i18n/fail";
import { unavailable } from "../janus/janus.errors";

// The writes on an invitation's record. Each is conditional on the record's
// version (an optimistic lock): of two requests that read the same record, one
// writes and the other is refused.

type Ports = { store: InvitationStore; clock: Clock };

export const REASONS = {
  expired: "invitations.errors.expired",
  accepted: "invitations.errors.already-accepted",
  revoked: "invitations.errors.revoked",
  unknown: "invitations.errors.invalid",
} as const;

export const refused = (reason: keyof typeof REASONS) =>
  fail(REASONS[reason], { status: 400 });

// Why a claim lost, from the record as it is now: another accept, a
// revocation or a resend (a new code) may have written it.
async function lostClaim({ store, clock }: Ports, read: InvitationRecord) {
  const now = await store.findInvitation(read.id);
  if (!now) return refused("unknown");
  if (now.status === "accepted") return refused("accepted");
  if (now.status === "revoked") return refused("revoked");
  if (now.codeHash !== read.codeHash) return refused("unknown");
  if (now.expiresAt <= clock.now()) return refused("expired");
  return unavailable();
}

export async function claim(
  ports: Ports,
  record: InvitationRecord,
  accountId: string,
): Promise<InvitationRecord> {
  const now = ports.clock.now();
  try {
    const claimed = await ports.store.updateInvitation(
      record.id,
      record.version,
      {
        updatedAt: now,
        status: "accepted",
        acceptedAt: now,
        acceptedBy: accountId,
      },
    );
    if (!claimed) throw refused("unknown");
    return claimed;
  } catch (error) {
    if (error instanceof StoreConflict) throw await lostClaim(ports, record);
    throw error;
  }
}

// Gives a claim back after a join that failed.
export async function release(ports: Ports, claimed: InvitationRecord) {
  try {
    await ports.store.updateInvitation(claimed.id, claimed.version, {
      updatedAt: ports.clock.now(),
      status: "pending",
      acceptedBy: null,
      acceptedAt: null,
    });
  } catch (error) {
    console.error(`invitation ${claimed.id} stays accepted`, error);
  }
}

// Takes over a claim that never joined, so that one retry at a time joins: the
// claim's date moves to now, and the grace starts again.
export async function reclaim(
  ports: Ports,
  record: InvitationRecord,
): Promise<InvitationRecord> {
  try {
    const claimed = await ports.store.updateInvitation(
      record.id,
      record.version,
      { updatedAt: ports.clock.now() },
    );
    if (!claimed) throw refused("unknown");
    return claimed;
  } catch (error) {
    if (error instanceof StoreConflict) throw refused("accepted");
    throw error;
  }
}

// A retry that failed leaves the claim as old as it was, so that the next one
// need not wait.
export async function unreclaim(
  ports: Ports,
  claimed: InvitationRecord,
  before: Date,
) {
  try {
    await ports.store.updateInvitation(claimed.id, claimed.version, {
      updatedAt: before,
    });
  } catch (error) {
    console.error(`invitation ${claimed.id} waits for its next retry`, error);
  }
}
