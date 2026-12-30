import { createScanner, type Scanner } from "@softistx/scan";
import type { Auditor } from "../core/audit";
import type { Scanning } from "../core/storage";
import { filesMongo, rememberScan } from "../modules/files/public";
import { env } from "./env";

// The server's scanner: the ClamAV daemon SCAN_HOST names, or none. Nothing
// connects until a file is scanned, and no health check asks it.
export const serverScanner = (): Scanner | undefined =>
  env.SCAN_HOST
    ? createScanner({ host: env.SCAN_HOST, port: env.SCAN_PORT })
    : undefined;

// What the upload routes take to scan: nothing without a scanner.
export const scanningOf = (
  scanner: Scanning["scanner"] | undefined,
  auditor: Auditor,
): Scanning | undefined =>
  scanner && {
    scanner,
    remember: (database, key, verdict) =>
      rememberScan(filesMongo(database), key, verdict),
    auditor,
  };
