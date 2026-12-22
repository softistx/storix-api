import {
  type ClavixMachine,
  ClavixMachineError,
} from "@softistx/alxia-clavix/machine";
import { unavailable } from "../janus/janus.errors";

// Makes sure an invited address has a user at the identity provider, so the
// invitee can sign in there. `createUser`, not `ensureUserByEmail`: that one
// spends the tenant's import budget (10 an hour). The provider mails nothing
// and the address is not marked as proved.
export function clavixInvitees(machine: Pick<ClavixMachine, "createUser">) {
  return async (email: string): Promise<void> => {
    try {
      await machine.createUser({ email, sendVerificationLink: false });
    } catch (error) {
      if (!(error instanceof ClavixMachineError)) throw error;
      if (error.code === "USER_EXISTS") return;
      console.error(
        `invitee not provisioned: ${error.reason} ${error.code ?? ""}`,
      );
      throw unavailable();
    }
  };
}
