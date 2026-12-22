import { describe, expect, test } from "bun:test";
import { ClavixMachineError } from "@softistx/alxia-clavix/machine";
import { clavixInvitees } from "./clavix.invitees";

type Create = Parameters<typeof clavixInvitees>[0]["createUser"];

function machine(failure?: Error) {
  const created: Parameters<Create>[0][] = [];
  const createUser = (async (input) => {
    created.push(input);
    if (failure) throw failure;
    return {} as Awaited<ReturnType<Create>>;
  }) as Create;
  return { created, provision: clavixInvitees({ createUser }) };
}

const address = "grace@storix.test";

describe("providing an invitee at the identity provider", () => {
  test("creates the user and asks for no mail", async () => {
    const { created, provision } = machine();
    await provision(address);
    expect(created).toEqual([{ email: address, sendVerificationLink: false }]);
  });

  test("an address that already has a user is fine", async () => {
    const taken = new ClavixMachineError("refused", "USER_EXISTS", 200);
    await expect(machine(taken).provision(address)).resolves.toBeUndefined();
  });

  test.each([
    new ClavixMachineError("unreachable"),
    new ClavixMachineError("token_refused", "invalid_client", 401),
    new ClavixMachineError("refused", "RATE_LIMITED", 429),
  ])("%s is 503", async (failure) => {
    await expect(machine(failure).provision(address)).rejects.toMatchObject({
      extensions: { code: "identity.errors.unavailable" },
    });
  });

  test("any other fault is not hidden", async () => {
    const fault = new TypeError("boom");
    await expect(machine(fault).provision(address)).rejects.toBe(fault);
  });
});
