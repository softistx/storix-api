// A link's token: 256 random bits, base64url. Only its hash is stored.
export const newToken = (): string =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");

export const hashToken = (token: string): string =>
  new Bun.CryptoHasher("sha256").update(token).digest("hex");

// What a list shows to tell two links apart.
export const hintOf = (token: string): string => token.slice(-4);
