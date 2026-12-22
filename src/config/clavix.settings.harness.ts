import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A full set of CLAVIX_* values, their secrets in throwaway files.
export function clavixVariables() {
  const dir = mkdtempSync(join(tmpdir(), "storix-clavix-"));
  const file = (name: string, content: string) => {
    const path = join(dir, name);
    writeFileSync(path, content);
    chmodSync(path, 0o600);
    return path;
  };
  return {
    variables: {
      CLAVIX_ISSUER: "https://issuer.storix.test",
      CLAVIX_AUDIENCE: "https://api.storix.test/",
      CLAVIX_API_ORIGIN: "https://api.storix.test",
      CLAVIX_SCOPE: "storix:api",
      CLAVIX_WEBHOOK_SECRET_FILE: file("webhook", "w".repeat(32)),
      CLAVIX_MACHINE_CLIENT_ID: "machine",
      CLAVIX_MACHINE_SECRET_FILE: file("machine", "m".repeat(32)),
    },
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}
