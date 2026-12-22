import { alxia } from "@softistx/alxia";
import { createClavixResource } from "./clavix";
import type { ClavixSettings } from "./clavix.settings";

// A local identity provider for the specs: it serves its discovery document
// and key set, and signs access tokens and DPoP proofs with keys made here.

export const API = "https://api.storix.test";

const curve = { name: "ECDSA", namedCurve: "P-256" } as const;
const signing = { name: "ECDSA", hash: "SHA-256" } as const;
const base64url = (data: ArrayBuffer | string) =>
  (typeof data === "string"
    ? Buffer.from(data)
    : Buffer.from(new Uint8Array(data))
  ).toString("base64url");
const sha256 = async (text: string) =>
  base64url(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );
const now = () => Math.floor(Date.now() / 1000);

async function jws(header: object, claims: object, key: CryptoKey) {
  const input = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const bytes = new TextEncoder().encode(input);
  return `${input}.${base64url(await crypto.subtle.sign(signing, key, bytes))}`;
}

const keyPair = () =>
  crypto.subtle.generateKey(curve, true, ["sign", "verify"]);

export async function localIssuer() {
  const keys = await keyPair();
  const client = await keyPair();
  const clientJwk = await crypto.subtle.exportKey("jwk", client.publicKey);
  const { crv, kty, x, y } = clientJwk;
  const thumbprint = await sha256(JSON.stringify({ crv, kty, x, y }));
  const publicJwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
  const server = Bun.serve({
    port: 0,
    fetch: (request): Response =>
      new URL(request.url).pathname === "/jwks"
        ? Response.json({
            keys: [{ ...publicJwk, kid: "k1", alg: "ES256", use: "sig" }],
          })
        : Response.json({ issuer, jwks_uri: `${issuer}/jwks` }),
  });
  const issuer: string = `http://localhost:${server.port}`;

  // `claims` replaces the defaults; an `undefined` one is left out.
  const token = (claims: Record<string, unknown> = {}) =>
    jws(
      { alg: "ES256", typ: "at+jwt", kid: "k1" },
      {
        iss: issuer,
        aud: `${API}/`,
        sub: "person-1",
        client_id: "web",
        scope: "storix:api",
        iat: now(),
        exp: now() + 300,
        jti: crypto.randomUUID(),
        cnf: { jkt: thumbprint },
        ...claims,
      },
      keys.privateKey,
    );

  const proof = async (
    accessToken: string,
    url = `${API}/me`,
    method = "GET",
  ) =>
    jws(
      { alg: "ES256", typ: "dpop+jwt", jwk: { crv, kty, x, y } },
      {
        htm: method,
        htu: url,
        iat: now(),
        jti: crypto.randomUUID(),
        ath: await sha256(accessToken),
      },
      client.privateKey,
    );

  return { issuer, token, proof, stop: () => server.stop(true) };
}

export const settingsFor = (issuer: string): ClavixSettings => ({
  issuer,
  audience: `${API}/`,
  origin: API,
  scope: "storix:api",
  webhookSecretFile: "unused",
  machineClientId: "unused",
  machineSecretFile: "unused",
});

// One guarded route that answers the viewer the resource found.
export function guardedApp(
  issuer: string,
  replay: Parameters<typeof createClavixResource>[0]["replay"],
  onError: (error: unknown) => void = () => {},
) {
  const resource = createClavixResource({
    settings: settingsFor(issuer),
    replay,
    viewerOf: (principal) => ({ subject: principal.subject }),
    onError,
  });
  return alxia()
    .use(resource.viewer)
    .get("/me", ({ viewer, reply }) => reply(200, { viewer }));
}

export const call = (authorization?: string, dpop?: string) =>
  new Request(`${API}/me`, {
    headers: {
      ...(authorization === undefined ? {} : { authorization }),
      ...(dpop === undefined ? {} : { dpop }),
    },
  });
