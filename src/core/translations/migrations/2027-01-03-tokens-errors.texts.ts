import type { Texts } from "@softistx/alxia-i18n";

// The refusals of scoped tokens. Frozen with the migration.
export const texts: Texts = {
  "tokens.errors.invalid": {
    en: "This token is unknown or has expired.",
    fr: "Ce jeton est inconnu ou a expiré.",
  },
  "tokens.errors.origin": {
    en: "This token cannot be used from this site.",
    fr: "Ce jeton ne peut pas être utilisé depuis ce site.",
  },
  "tokens.errors.mode": {
    en: "This token does not allow this action.",
    fr: "Ce jeton n’autorise pas cette action.",
  },
  "tokens.errors.outside-folder": {
    en: "This is outside the folder the token opens.",
    fr: "Ceci se trouve hors du dossier ouvert par le jeton.",
  },
  "tokens.errors.client-inactive": {
    en: "The app that issued this token no longer has access.",
    fr: "L’application qui a émis ce jeton n’a plus accès.",
  },
  "tokens.errors.unavailable": {
    en: "Temporary access is unavailable for now. Try again shortly.",
    fr: "L’accès temporaire est indisponible pour le moment. Réessayez bientôt.",
  },
};
