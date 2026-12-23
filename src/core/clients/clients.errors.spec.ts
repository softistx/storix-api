import { describe, expect, test } from "bun:test";
import {
  alreadyBound,
  clientAppConflict,
  clientAppNotFound,
  clientForbidden,
  notBound,
  tooManyClientApps,
} from "./clients.errors";
import { MAX_BINDINGS } from "./scopes";

describe("the refusals of client apps", () => {
  test.each([
    [notBound(), "not-bound", 403],
    [clientForbidden(), "forbidden", 403],
    [clientAppNotFound(), "not-found", 404],
    [clientAppConflict(), "conflict", 409],
    [alreadyBound(), "already-bound", 409],
    [tooManyClientApps(), "limit", 409],
  ])("%s", (error, slug, status) => {
    expect(error.extensions).toMatchObject({
      code: `client-apps.errors.${slug}`,
      http: { status },
    });
  });

  test("names the refused field, and the cap", () => {
    expect(clientForbidden("viewer").extensions["params"]).toEqual({
      field: "viewer",
    });
    expect(tooManyClientApps().extensions["params"]).toEqual({
      max: MAX_BINDINGS,
    });
  });
});
