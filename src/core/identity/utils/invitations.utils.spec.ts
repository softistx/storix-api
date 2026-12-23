import { describe, expect, test } from "bun:test";
import { StoreFailure } from "@softistx/janus";
import { GraphQLError } from "graphql";
import type { Principal } from "../identity.port";
import {
  eachField,
  invitationLink,
  roleLabel,
  withJanus,
} from "./invitations.utils";

const viewer = { accountId: "a1" } as Principal;
const run = (resolve: () => unknown) => {
  const field = eachField({ f: resolve })["f"];
  return field?.(null, null, { viewer: null });
};

describe("roleLabel and invitationLink", () => {
  test("a role is capitalised", () => {
    expect(roleLabel("ADMIN")).toBe("Admin");
  });

  test("the code rides in the fragment", () => {
    expect(invitationLink("https://ui.example.com", "c0de")).toBe(
      "https://ui.example.com/invitations/accept#c0de",
    );
  });
});

describe("withJanus", () => {
  test("names the signed-in account, or nobody, and keeps the context", async () => {
    const signedIn = withJanus({ viewer, extra: 1 });

    expect(Reflect.get(signedIn, "extra")).toBe(1);
    expect(await signedIn.janus.user()).toEqual({ type: "user", id: "a1" });
    expect(await withJanus({ viewer: null }).janus.user()).toBeNull();
  });
});

describe("eachField", () => {
  test("answers what the field answers", async () => {
    expect(await run(() => 1)).toBe(1);
  });

  test("words janus-graphql's refusals and a failing store as the API's", async () => {
    const refusal = new GraphQLError("x", {
      extensions: { code: "INVITATION_LIMIT" },
    });

    await expect(
      run(() => Promise.reject(refusal)) as Promise<unknown>,
    ).rejects.toMatchObject({
      extensions: { code: "invitations.errors.limit" },
    });
    await expect(
      run(() => Promise.reject(new StoreFailure("down"))) as Promise<unknown>,
    ).rejects.toMatchObject({
      extensions: { code: "identity.errors.unavailable" },
    });
  });

  test("leaves any other error alone", async () => {
    const error = new Error("boom");

    await expect(
      run(() => Promise.reject(error)) as Promise<unknown>,
    ).rejects.toBe(error);
  });
});
