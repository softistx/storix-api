import type { Texts } from "@softistx/alxia-i18n";

// The refusals of client apps and of their requests. Frozen with the migration.
export const texts: Texts = {
  "client-apps.errors.not-bound": {
    en: "This app has no access to the workspace.",
    fr: "Cette application n’a pas accès à cet espace de travail.",
  },
  "client-apps.errors.forbidden": {
    en: "This app is not allowed to do this.",
    fr: "Cette application n’est pas autorisée à faire cela.",
  },
  "client-apps.errors.not-found": {
    en: "This client app no longer exists.",
    fr: "Cette application cliente n’existe plus.",
  },
  "client-apps.errors.conflict": {
    en: "This client app has changed since you opened it. Reload and try again.",
    fr: "Cette application cliente a changé depuis son ouverture. Rechargez puis réessayez.",
  },
  "client-apps.errors.already-bound": {
    en: "This client is already bound to the workspace.",
    fr: "Ce client est déjà lié à l’espace de travail.",
  },
  "client-apps.errors.limit": {
    en: "The workspace already has {max} client apps, its maximum.",
    fr: "L’espace de travail compte déjà {max} applications clientes, son maximum.",
  },
  "client-apps.errors.origin": {
    en: "Enter an https origin, such as https://app.example.com.",
    fr: "Saisissez une origine https, par exemple https://app.example.com.",
  },
};
