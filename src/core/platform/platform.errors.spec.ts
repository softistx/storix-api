import { describe, expect, test } from "bun:test";
import { OPERATOR_ERRORS, OperatorError } from "@softistx/alxia-operators";
import { InvalidCursorError } from "@softistx/mongo";
import { GraphQLError } from "graphql";
import {
  notOperator,
  operatorForbidden,
  ownerDisabled,
  ownerNotFound,
  platform,
  platformRefusal,
} from "./platform.errors";

const read = (error: unknown) => (error as GraphQLError).extensions;

describe("platform errors", () => {
  test("the module's own refusals", () => {
    expect(read(notOperator())["code"]).toBe("platform.errors.not-found");
    expect(read(operatorForbidden())["code"]).toBe("platform.errors.forbidden");
    expect(read(ownerNotFound())["code"]).toBe(
      "platform.errors.account-not-found",
    );
    expect(read(ownerDisabled())["code"]).toBe(
      "platform.errors.account-disabled",
    );
  });

  test("every refusal of the package has a code of ours", () => {
    for (const code of Object.keys(OPERATOR_ERRORS)) {
      const refusal = platformRefusal(
        new OperatorError(code as keyof typeof OPERATOR_ERRORS),
      );
      const ours = read(refusal)["code"] as string;
      expect(refusal).toBeInstanceOf(GraphQLError);
      expect(
        ours === "workspaces.errors.suspended" ||
          (platform as readonly string[]).includes(ours),
      ).toBeTrue();
    }
  });

  test("a wait is carried, a bad cursor mapped, anything else untouched", () => {
    const soon = platformRefusal(new OperatorError("INVITE_TOO_SOON", 90));
    expect(read(soon)["retryAfter"]).toBe(90);
    expect(read(platformRefusal(new InvalidCursorError("bad")))["code"]).toBe(
      "validation.errors.invalid-cursor",
    );
    const other = new Error("boom");
    expect(platformRefusal(other)).toBe(other);
  });
});
