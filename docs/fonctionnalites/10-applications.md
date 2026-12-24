# Applications connectées et jetons

## À quoi ça sert

Une autre application peut utiliser storix pour le compte d'un espace : y
ranger des fichiers, les partager, et indiquer où elle les utilise. Elle est
enregistrée chez le fournisseur d'identité puis rattachée à l'espace.

## Qui peut faire quoi

| Action | Propriétaire | Administrateur | Membre |
| --- | --- | --- | --- |
| Rattacher, modifier, révoquer une application | oui | oui | non |

Ces actions demandent une identité confirmée récemment.

## Les règles

- 20 applications au plus par espace. Chacune reçoit seulement les droits
  choisis : lire les fichiers, les écrire, les partager, créer des jetons,
  déclarer des usages.
- Une application a son propre espace de fichiers.
- On peut la désactiver (provisoire) ou la révoquer (définitif).

## Jetons

Une application autorisée peut créer un **jeton** court pour la page d'un de ses
utilisateurs : limité à un dossier, à la lecture ou à l'envoi, et à un seul site
autorisé. Il dure de 1 à 60 minutes (15 par défaut). Voir le
[widget](11-widget.md).

## Où un fichier est utilisé

- Une application autorisée déclare qu'elle utilise un fichier (par exemple
  dans un article), avec un libellé et une adresse.
- Les personnes qui peuvent lire le fichier voient ces usages (100 au plus
  affichés).
- Mettre à la corbeille un fichier utilisé, ou un dossier qui en contient, est
  refusé, sauf si l'on force la suppression.
- Les usages d'une application désactivée comptent toujours ; ceux d'une
  application révoquée ne comptent plus.
