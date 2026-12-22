import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { clavixImporters, janusImporters } from "./janus-imports-check";

describe("janusImporters", () => {
  test("allows the identity seam and nothing else", () => {
    const files = {
      "src/core/identity/services/identity.janus.ts":
        'import { createJanus } from "@softistx/janus";',
      "src/config/auth.ts": 'import { x } from "@softistx/janus-mongo";',
      "src/modules/nodes/services/nodes.service.ts":
        'import { StoreFailure } from "@softistx/janus";',
      "src/modules/files/services/files.service.ts":
        'import("@softistx/janus-graphql");',
      "src/modules/teams/teams.ts": 'import { a } from "@softistx/mongo";',
    };
    expect(janusImporters(files)).toEqual([
      "src/modules/files/services/files.service.ts",
      "src/modules/nodes/services/nodes.service.ts",
    ]);
  });

  test("refuses a subpath import and a side-effect import", () => {
    expect(
      janusImporters({
        "src/http/a.ts": 'import { totpCode } from "@softistx/janus/testing";',
        "src/http/b.ts": 'import "@softistx/janus-mail";',
      }),
    ).toEqual(["src/http/a.ts", "src/http/b.ts"]);
  });

  test("the identity provider's package stays inside its seam", () => {
    const source = 'import { clavixEnv } from "@softistx/alxia-clavix/env";';
    expect(
      clavixImporters({
        "src/config/clavix.ts": source,
        "src/config/clavix.settings.ts": source,
        "src/core/identity/services/clavix/clavix.claims.ts": source,
        "src/config/env.ts": source,
        "src/http/context.ts": source,
      }),
    ).toEqual(["src/config/env.ts", "src/http/context.ts"]);
  });

  test("the tree itself keeps both inside the seam", async () => {
    const root = new URL("../..", import.meta.url).pathname;
    const files: Record<string, string> = {};
    for await (const file of new Glob("src/**/*.ts").scan({ cwd: root })) {
      if (file === "src/scripts/janus-imports-check.spec.ts") continue;
      files[file] = await Bun.file(`${root}${file}`).text();
    }
    expect(janusImporters(files)).toEqual([]);
    expect(clavixImporters(files)).toEqual([]);
  });
});
