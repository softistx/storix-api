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
  onUnjoined: (accepted: Accepted) => Promise<boolean>;
};

// A claim younger than this may still be joining in the request that made it.
const JOIN_GRACE_MS = 60_000;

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
  const { accounts, store, clock, onAccepted, onUnjoined } = ports;

  // The pending record the code names. Previewed again after the read: the
  // code is still the current one of the record read.
  async function pendingOf(code: string): Promise<InvitationRecord> {
    const { id } = await accounts.invitations.preview(code);
    const record = await store.findInvitation(id);
    await accounts.invitations.preview(code);
    if (!record) throw fail(REASONS.unknown, { status: 400 });
    return record;
  }

  // Why a claim lost, from the record as it is now: another accept, a
  // revocation or a resend (a new code) may have written it.
  async function lostClaim(read: InvitationRecord) {
    const now = await store.findInvitation(read.id);
    const refusal = (reason: keyof typeof REASONS) =>
      fail(REASONS[reason], { status: 400 });
    if (!now) return refusal("unknown");
    if (now.status === "accepted") return refusal("accepted");
    if (now.status === "revoked") return refusal("revoked");
    if (now.codeHash !== read.codeHash) return refusal("unknown");
    if (now.expiresAt <= clock.now()) return refusal("expired");
    return unavailable();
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
      if (error instanceof StoreConflict) throw await lostClaim(record);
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

  // Only the invited, verified address accepts.
  function assertInvitee(principal: Principal, record: InvitationRecord) {
    if (!principal.emailVerified) throw emailUnverified();
    if (principal.email.toLowerCase() !== record.email.toLowerCase()) {
      throw fail("invitations.errors.wrong-address", { status: 403 });
    }
  }

  // The record this account claimed long enough ago, not lapsed: its request
  // may have died before the join. A spent code has no preview, so it is found
  // by the hash the store keeps (sha256, hex).
  async function claimedBy(accountId: string, code: string) {
    const hash = new Bun.CryptoHasher("sha256").update(code).digest("hex");
    const record = await store.findInvitationByCodeHash(hash);
    if (record?.status !== "accepted" || record.acceptedBy !== accountId) {
      return null;
    }
    const now = clock.now().getTime();
    const settled =
      now - (record.acceptedAt?.getTime() ?? now) >= JOIN_GRACE_MS;
    return settled && record.expiresAt.getTime() > now ? record : null;
  }

  const joinOf = (record: InvitationRecord, accountId: string) =>
    ({
      scope: record.scope,
      role: record.role,
      accountId,
      invitedBy: record.invitedBy,
    }) as Accepted;

  const viewOf = ({ id, scope, email, name, role }: InvitationRecord) => ({
    id,
    scope,
    email,
    name,
    role,
  });

  async function accept(
    principal: Principal,
    code: string,
    assertOpen: (scope: string) => Promise<void>,
  ): Promise<AcceptedInvitation> {
    const { accountId } = principal;
    const unjoined = await claimedBy(accountId, code);
    const record = unjoined ?? (await pendingOf(code));
    await assertOpen(record.scope);
    assertInvitee(principal, record);
    if (unjoined) {
      if (await onUnjoined(joinOf(unjoined, accountId))) {
        return viewOf(unjoined);
      }
      throw fail(REASONS.accepted, { status: 400 });
    }
    const claimed = await claim(record, accountId);
    try {
      await onAccepted(joinOf(claimed, accountId));
    } catch (error) {
      await release(claimed);
      throw error;
    }
    return viewOf(claimed);
  }

  return async (
    principal: Principal,
    code: string,
    assertOpen: (scope: string) => Promise<void>,
  ) => {
    try {
      return await accept(principal, code, assertOpen);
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
