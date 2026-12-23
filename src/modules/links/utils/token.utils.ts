export { hashToken, newToken } from "@/core/shared/secrets.utils";

// What a list shows to tell two links apart.
export const hintOf = (token: string): string => token.slice(-4);
