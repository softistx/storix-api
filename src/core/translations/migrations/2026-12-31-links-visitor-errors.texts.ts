import type { Texts } from "@softistx/alxia-i18n";

// The refusals a share link's visitor gets. Frozen with the migration.
export const texts: Texts = {
  "links.errors.password": {
    en: "Wrong password.",
    fr: "Mot de passe incorrect.",
  },
  "links.errors.locked": {
    en: "Too many wrong passwords. Try again in {minutes} min.",
    fr: "Trop de mots de passe erronés. Réessayez dans {minutes} min.",
  },
  "links.errors.unavailable": {
    en: "Share links cannot be opened right now.",
    fr: "Impossible d'ouvrir les liens de partage pour le moment.",
  },
};
