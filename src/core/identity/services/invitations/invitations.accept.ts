import {
  type Clock,
  InvitationInvalidError,
  type InvitationRecord,
  type InvitationStore,
  StoreFailure,
} from "@softistx/janus";
import { fail } from "@/i18n/fail";
import type { AcceptedInvitation, Principal } from "../../identity.port";
import type { Accepted, Accounts } from "../janus/janus.accounts";
import { emailUnverified, unavailable } from "../janus/janus.errors";
import {
  claim,
  REASONS,
  reclaim,
  refused,
  release,
  unreclaim,
} from "./invitations.claim";
import { codeHash, isUnjoinedClaim, joinOf, viewOf } from "./invitations.utils";

type Ports = {
  accounts: Accounts;
  store: InvitationStore;
  clock: Clock;
  onAccepted: (accepted: Accepted) => Promise<void>;
  onUnjoined: (accepted: Accepted) => Promise<boolean>;
};

type AssertOpen = (scope: string) => Promise<void>;

// The pending record the code names. Previewed again after the read: the code
// is still the current one of the record read.
async function pendingOf(
  { accounts, store }: Ports,
  code: string,
): Promise<InvitationRecord> {
  const { id } = await accounts.invitations.preview(code);
  const record = await store.findInvitation(id);
  await accounts.invitations.preview(code);
  if (!record) throw refused("unknown");
  return record;
}

// The record this account claimed and may not have joined: its request may
// have died before the join. A spent code has no preview, so it is found by
// the hash the store keeps.
async function unjoinedOf(
  { store, clock }: Ports,
  accountId: string,
  code: string,
) {
  const record = await store.findInvitationByCodeHash(codeHash(code));
  return record && isUnjoinedClaim(record, accountId, clock.now())
    ? record
    : null;
}

// Only the invited, verified address accepts.
function assertInvitee(principal: Principal, record: InvitationRecord) {
  if (!principal.emailVerified) throw emailUnverified();
  if (principal.email.toLowerCase() !== record.email.toLowerCase()) {
    throw fail("invitations.errors.wrong-address", { status: 403 });
  }
}

// The join of a claim that never joined, taken over first: of two retries,
// one joins. The join only ever adds a member.
async function finishJoin(
  ports: Ports,
  record: InvitationRecord,
  accountId: string,
) {
  const claimed = await reclaim(ports, record);
  let added: boolean;
  try {
    added = await ports.onUnjoined(joinOf(claimed, accountId) as Accepted);
  } catch (error) {
    await unreclaim(ports, claimed, record.updatedAt);
    throw error;
  }
  if (!added) throw refused("accepted");
  return viewOf(claimed);
}

// Claims a pending invitation and joins; a join that fails gives the claim back.
async function claimAndJoin(
  ports: Ports,
  record: InvitationRecord,
  accountId: string,
) {
  const claimed = await claim(ports, record, accountId);
  try {
    await ports.onAccepted(joinOf(claimed, accountId) as Accepted);
  } catch (error) {
    await release(ports, claimed);
    throw error;
  }
  return viewOf(claimed);
}

async function accept(
  ports: Ports,
  principal: Principal,
  code: string,
  assertOpen: AssertOpen,
): Promise<AcceptedInvitation> {
  const { accountId } = principal;
  const unjoined = await unjoinedOf(ports, accountId, code);
  const record = unjoined ?? (await pendingOf(ports, code));
  await assertOpen(record.scope);
  assertInvitee(principal, record);
  return unjoined
    ? finishJoin(ports, unjoined, accountId)
    : claimAndJoin(ports, record, accountId);
}

// janus's errors as the API answers them.
function acceptRefusal(error: unknown): unknown {
  if (error instanceof InvitationInvalidError) {
    const reason = error.reason as keyof typeof REASONS;
    return refused(reason in REASONS ? reason : "unknown");
  }
  if (error instanceof StoreFailure) return unavailable();
  return error;
}

// An invitation is accepted by the person signed in with its address. The code
// is read by janus; the claim is the record's version, so of two concurrent
// accepts, or of two retries, one wins.
export const invitationAccept =
  (ports: Ports) =>
  async (principal: Principal, code: string, assertOpen: AssertOpen) => {
    try {
      return await accept(ports, principal, code, assertOpen);
    } catch (error) {
      throw acceptRefusal(error);
    }
  };
