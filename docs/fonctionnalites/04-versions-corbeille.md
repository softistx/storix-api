# Versions, corbeille et quota

## Versions

- Envoyer une nouvelle version d'un fichier garde l'ancienne. Une note de 500
  caractères au plus peut l'accompagner.
- Restaurer une ancienne version en crée une nouvelle : rien n'est écrasé.
  Le fichier reprend le point focal qu'il avait avec cette version.
- On peut supprimer une version, sauf la version courante.
- Envoyer une version saine, ou en restaurer une, rend de nouveau lisible un
  fichier bloqué par l'[antivirus](03-fichiers.md#antivirus).
- Les versions au-delà du nombre ou de l'âge fixés par l'espace sont
  supprimées automatiquement, jamais la version courante.

## Corbeille

- Supprimer met à la corbeille. L'élément n'est alors visible que de son
  propriétaire : les partages et les liens ne donnent plus accès.
- Seul le propriétaire peut restaurer, supprimer définitivement ou vider sa
  corbeille.
- Restaurer remet l'élément à sa place, ou dans « Mes fichiers » si le dossier
  n'existe plus ; en cas de nom déjà pris, un numéro est ajouté.
- Un [fichier utilisé par une application](10-applications.md) ne se supprime
  pas sans le confirmer.
- Après la durée fixée par l'espace (30 jours par défaut), la suppression est
  définitive. Elle emporte versions, partages, liens et favoris.

## Quota

- Chaque espace a un quota de stockage, **10 Gio par défaut**. Seul
  l'exploitant de la plateforme peut le changer.
- Les versions et la corbeille comptent. Une copie ne compte pas une seconde
  fois : le même contenu n'est compté qu'une fois.
- Un envoi qui dépasserait le quota est refusé.
- Les propriétaires et administrateurs sont prévenus à 85 % puis à 95 %.
