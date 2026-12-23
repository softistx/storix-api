import type { Recipient } from "@softistx/notify";
import { requireAccountSession } from "@/core/access";

// Who a notice belongs to: an account of this product. The issuer is a fixed
// name, so the rows stay valid whichever identity provider signs the account
// in.
export const RECIPIENT_ISSUER = "storix";

export const recipientOf = (accountId: string): Recipient => ({
  iss: RECIPIENT_ISSUER,
  sub: accountId,
});

// Whose notices a request reads: the signed-in account's, never another's.
export const viewerRecipient = (
  ctx: Parameters<typeof requireAccountSession>[0],
) => recipientOf(requireAccountSession(ctx).accountId);
