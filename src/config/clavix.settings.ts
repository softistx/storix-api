import { ClavixEnvError, clavixEnv } from "@softistx/alxia-clavix/env";

// The identity provider's settings, all set or all absent.
export type ClavixSettings = {
  issuer: string;
  audience: string;
  origin: string;
  scope: string;
  webhookSecretFile: string;
  machineClientId: string;
  machineSecretFile: string;
};

const variables: Record<keyof ClavixSettings, string> = {
  issuer: "CLAVIX_ISSUER",
  audience: "CLAVIX_AUDIENCE",
  origin: "CLAVIX_API_ORIGIN",
  scope: "CLAVIX_SCOPE",
  webhookSecretFile: "CLAVIX_WEBHOOK_SECRET_FILE",
  machineClientId: "CLAVIX_MACHINE_CLIENT_ID",
  machineSecretFile: "CLAVIX_MACHINE_SECRET_FILE",
};

// Undefined when none is set, outside production (which requires them all). A
// wrong value or a partial set throws one
// `ClavixEnvError` naming the variables, never a value. An empty variable, and
// an empty webhook secret file, count as unset.
export function readClavixSettings(
  source: Record<string, string | undefined>,
  production: boolean,
): ClavixSettings | undefined {
  const read = clavixEnv({ source, production });
  const {
    issuer,
    audience,
    origin,
    scope,
    webhookSecretFile,
    machineClientId,
    machineSecretFile,
  } = read;
  if (
    issuer &&
    audience &&
    origin &&
    scope &&
    webhookSecretFile &&
    machineClientId &&
    machineSecretFile
  ) {
    return {
      issuer,
      audience,
      origin,
      scope,
      webhookSecretFile,
      machineClientId,
      machineSecretFile,
    };
  }
  const names = Object.entries(variables);
  const missing = names.filter(([key]) => !Reflect.get(read, key));
  if (missing.length === names.length && !production) return undefined;
  throw new ClavixEnvError(
    missing.map(([, name]) => ({
      name,
      message: "is required: the identity provider's settings go together",
    })),
  );
}
