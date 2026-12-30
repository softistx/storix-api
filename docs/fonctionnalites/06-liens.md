# Liens de partage et liens de dépôt

## À quoi ça sert

Donner un accès à quelqu'un qui n'a pas de compte :

- **lien de consultation** : voir et télécharger un fichier ou un dossier ;
- **lien de dépôt** : envoyer des fichiers dans un dossier, sans voir ce qu'il
  contient.

## Qui peut faire quoi

| Action | Qui |
| --- | --- |
| Créer, modifier, renouveler un lien | le propriétaire de l'élément, ou une personne qui l'a en modification |
| Révoquer un lien | les mêmes, son créateur, un administrateur ou propriétaire de l'espace |
| Voir la liste des liens | administrateurs et propriétaires : tous ; les autres : les leurs et ceux de leurs fichiers |

## Les règles

- Un lien expire : 7 jours par défaut, et jamais au-delà de la durée maximale
  de l'espace.
- L'adresse secrète n'est montrée qu'une fois. La renouveler rend l'ancienne
  inutilisable. La révocation est définitive.
- Mot de passe facultatif (8 à 200 caractères), ou obligatoire si l'espace
  l'exige. Tant qu'il n'est pas saisi, rien n'est révélé.
- Un lien de consultation peut limiter le nombre de téléchargements. Un lien de
  dépôt peut limiter le nombre de fichiers (10 000 au plus), le volume total et
  les types acceptés.
- Un lien cesse de fonctionner si l'élément est dans la corbeille, ou si la
  personne qui l'a créé ou renouvelé ne peut plus le partager.

## Côté visiteur

- 5 essais de mot de passe par 10 minutes ; après 50 essais en une heure, le
  lien est bloqué 15 minutes.
- Une visite s'arrête après 30 minutes sans activité, et dure 12 heures au
  plus.
- Les fichiers déposés appartiennent au propriétaire du dossier. Le visiteur ne
  voit que le nom de ce qu'il envoie. 30 envois par heure au plus.
- Un lien ne montre ni les fichiers en attente de vérification ni les fichiers
  infectés ; un lien posé sur un tel fichier répond « introuvable ». Un dépôt
  est refusé quand la [vérification](03-fichiers.md#antivirus) est
  indisponible.
