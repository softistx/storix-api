import { afterAll, expect, test } from "bun:test";
import { clavixMachineOf } from "./clavix";
import { settingsFor } from "./clavix.harness";
import { clavixVariables } from "./clavix.settings.harness";

const { variables, remove } = clavixVariables();
afterAll(remove);

test("the users API client asks for the write and the read scope", async () => {
  const asked: (string | null)[] = [];
  const provider = async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const request = new Request(input, init);
    if (new URL(request.url).pathname !== "/token")
      return Response.json({ data: { user: null } });
    asked.push(new URLSearchParams(await request.text()).get("scope"));
    return Response.json({
      access_token: "token",
      token_type: "DPoP",
      expires_in: 60,
    });
  };
  const machine = clavixMachineOf(
    {
      ...settingsFor(variables.CLAVIX_ISSUER),
      machineSecretFile: variables.CLAVIX_MACHINE_SECRET_FILE,
    },
    Object.assign(provider, { preconnect: () => {} }),
  );

  expect(await machine.user({ id: "person-1" })).toBeNull();
  expect(asked).toEqual(["clavix:users clavix:users.read"]);
});
