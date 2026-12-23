import type { Texts } from "@softistx/alxia-i18n";

// Frozen with the migration that writes it. The two refusals of the Web Push
// operations, and the generic title a push shows when its preview is off.
export const texts: Texts = {
  "notifications.errors.push-unavailable": {
    en: "Push notifications are not available on this server.",
    fr: "Les notifications push ne sont pas disponibles sur ce serveur.",
  },
  "notifications.errors.invalid-subscription": {
    en: "This browser’s push subscription is not valid.",
    fr: "L’abonnement push de ce navigateur n’est pas valide.",
  },
  "notifications.push.title": {
    en: "You have a new notification",
    fr: "Vous avez une nouvelle notification",
  },
};
