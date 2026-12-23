import type { Texts } from "@softistx/alxia-i18n";

// The refusals of a drop link's upload, and the notice its maker gets. Frozen
// with the migration.
export const texts: Texts = {
  "links.errors.drop-limit": {
    en: "This file cannot be added: it is of a type, size or number the link does not take.",
    fr: "Ce fichier ne peut pas être ajouté : son type, sa taille ou le nombre de fichiers dépasse ce que le lien accepte.",
  },
  "links.errors.drop-closed": {
    en: "This folder cannot take files at the moment.",
    fr: "Ce dossier ne peut pas recevoir de fichiers pour le moment.",
  },
  "notifications.mail.drop.subject": {
    en: "Files were added to {node}",
    fr: "Des fichiers ont été ajoutés à {node}",
  },
  "notifications.mail.drop.body": {
    en: "Someone added files to {node} in {workspace} through your share link.",
    fr: "Quelqu’un a ajouté des fichiers à {node} dans {workspace} par votre lien de partage.",
  },
};
