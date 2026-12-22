import type { ClavixMachine } from "@softistx/alxia-clavix/machine";
import type { AccountDirectory } from "../janus/janus.directory";
import { sameAddress } from "./clavix.accounts.utils";

export type ReassignedPorts = {
  machine: Pick<ClavixMachine, "user">;
  directory: AccountDirectory;
};

// An account already linked to other people of the issuer holds the address a
// new person verified. The address is free only when the provider shows each of
// them with another verified address: the account then moves to it. One the
// provider does not know, or that it shows with no verified or the same
// address, keeps the account: "not found" is never "free". A provider that
// cannot answer throws. True when the account no longer holds the address.
export async function releaseAddress(
  { machine, directory }: ReassignedPorts,
  { accountId, email }: { accountId: string; email: string },
  subjects: readonly string[],
): Promise<boolean> {
  const addresses: string[] = [];
  for (const id of subjects) {
    const user = await machine.user({ id });
    if (!user?.emailVerified || sameAddress(user.email, email)) return false;
    addresses.push(user.email);
  }
  for (const address of addresses) {
    if (await directory.move(accountId, address)) break;
  }
  return (await directory.find(email))?.id !== accountId;
}
