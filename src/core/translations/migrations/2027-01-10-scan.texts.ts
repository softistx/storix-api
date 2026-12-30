import type { Texts } from "@softistx/alxia-i18n";

// The antivirus: the two refusals of an upload, and the notice told to the
// owner of a stored file found to hold a known threat.
export const texts: Texts = {
  "storage.errors.infected": {
    en: "This file contains a known threat. It was refused and not kept.",
    fr: "Ce fichier contient une menace connue. Il a été refusé et n’a pas été conservé.",
  },
  "storage.errors.scan-unavailable": {
    en: "File checks are temporarily unavailable. Try again in a few minutes.",
    fr: "La vérification des fichiers est momentanément indisponible. Réessayez dans quelques minutes.",
  },
  "notifications.mail.infected.subject": {
    en: "A file was blocked: {node}",
    fr: "Un fichier a été bloqué : {node}",
  },
  "notifications.mail.infected.body": {
    en: "A known threat was found in {node} in {workspace}. The file can no longer be opened.",
    fr: "Une menace connue a été trouvée dans {node} ({workspace}). Le fichier ne peut plus être ouvert.",
  },
};
