import { describe, expect, test } from "bun:test";
import { actorOf } from "@softistx/alxia-operators";
import type { Principal } from "@/core/identity";
import {
  accountKeyOf,
  apiRoleOf,
  logActorOf,
  operatorsByActor,
  roleOfApi,
} from "./views.utils";

const principal = {
  accountId: "1",
  issuer: "https://issuer.test",
  subject: "sub-1",
} as Principal;

describe("the console's views", () => {
  test("name an account by the provider's issuer and subject", () => {
    const key = { issuer: "https://issuer.test", subject: "sub-1" };
    expect(accountKeyOf(principal)).toEqual(key);
    expect(logActorOf(principal)).toBe(actorOf(key));
  });

  test("write the roles as the API's and back", () => {
    expect(apiRoleOf("viewer")).toBe("VIEWER");
    expect(roleOfApi("OWNER")).toBe("owner");
  });

  test("files each operator under the log's name for them", () => {
    const operator = { issuer: "https://issuer.test", subject: "sub-1" };
    const found = operatorsByActor([operator as never]);
    expect(found.get(logActorOf(principal))).toBe(operator as never);
    expect(found.get("cli:operators:grant")).toBeUndefined();
  });
});
