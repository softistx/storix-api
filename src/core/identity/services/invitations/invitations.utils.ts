import type { InvitationRecord } from "@softistx/janus";

// A claim younger than this may still be joining in the request that made it.
export const JOIN_GRACE_MS = 60_000;

// The hash the store keeps of a code (sha256, hex).
export const codeHash = (code: string) =>
  new Bun.CryptoHasher("sha256").update(code).digest("hex");

// Whether `accountId` may finish the join of an invitation it claimed: claimed
// (`updatedAt` is the claim's date) long enough ago that its request is over,
// and not lapsed.
export function isUnjoinedClaim(
  record: InvitationRecord,
  accountId: string,
  now: Date,
): boolean {
  return (
    record.status === "accepted" &&
    record.acceptedBy === accountId &&
    now.getTime() - record.updatedAt.getTime() >= JOIN_GRACE_MS &&
    record.expiresAt > now
  );
}

export const joinOf = (record: InvitationRecord, accountId: string) => ({
  scope: record.scope,
  role: record.role,
  accountId,
  invitedBy: record.invitedBy,
});

export const viewOf = ({ id, scope, email, name, role }: InvitationRecord) => ({
  id,
  scope,
  email,
  name,
  role,
});
