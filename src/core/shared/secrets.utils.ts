// A bearer secret (a share link's, a grant's, a scoped token's): 256 random
// bits, base64url. Only its hash is ever stored.
export const newToken = (): string =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");

export const hashToken = (token: string): string =>
  new Bun.CryptoHasher("sha256").update(token).digest("hex");
