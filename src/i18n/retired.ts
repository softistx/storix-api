// Codes the API no longer answers. Their rows stay in `translations` (no data
// is removed, and an applied migration is never edited), so the coverage spec
// lets them be there. A retired code is never declared again.
export const retiredCodes: readonly string[] = [
  "auth.errors.api-key-not-accepted",
  "auth.errors.second-factor-required",
  "identity.errors.current-password-wrong",
  "identity.errors.invalid-credentials",
  "identity.errors.second-factor-invalid",
  "identity.errors.second-factor-state",
  "identity.errors.session-not-found",
  "identity.errors.token-invalid",
  "invitations.errors.password-required",
  "notifications.errors.not-found",
];
