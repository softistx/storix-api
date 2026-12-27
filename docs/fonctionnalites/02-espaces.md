# Espaces, membres, équipes et invitations

## À quoi ça sert

Un **espace** regroupe des membres et leurs fichiers ; deux espaces ne voient
rien l'un de l'autre. Une **équipe** est un groupe de membres, utile pour
partager en une seule fois.

## Qui peut faire quoi

| Action | Propriétaire | Administrateur | Membre |
| --- | --- | --- | --- |
| Voir l'espace, ses membres et ses équipes | oui | oui | oui |
| Changer les réglages | oui | oui | non |
| Changer le nom, le logo ou l'icône | oui | oui | non |
| Inviter, changer un rôle, retirer un membre | oui | oui | non |
| Nommer, modifier ou retirer un propriétaire | oui | non | non |
| Créer et gérer les équipes | oui | oui | non |
| Quitter l'espace | oui | oui | oui |

## Les règles

- On crée un espace avec un nom (100 caractères au plus) et une adresse courte
  (40 au plus). Son créateur en est propriétaire. 10 créations par heure au
  plus depuis une même adresse réseau.
- Il reste toujours au moins un propriétaire : le dernier ne peut ni être
  rétrogradé, ni retiré, ni partir.
- **Invitations** : envoyées par e-mail, valables 7 jours, utilisables une
  fois. 200 invitations en attente au plus par espace, 50 envois (ou renvois)
  par heure et par personne. On ne peut pas inviter quelqu'un qui est déjà
  membre.
- **Équipes** : nom de 100 caractères au plus, 1 000 membres au plus.
  Supprimer une équipe supprime les partages faits à cette équipe.

## Le nom et l'icône de l'espace

- Le nom (100 caractères au plus) peut changer ; l'adresse courte, jamais.
- L'espace peut avoir un **logo** (image JPEG, PNG ou WebP, 1 Mo au plus) ou
  une **icône** choisie dans la bibliothèque, jamais les deux : choisir l'un
  retire l'autre. On peut aussi n'avoir ni l'un ni l'autre.
- Tous les membres voient le logo, y compris depuis un autre de leurs espaces.
  Les personnes extérieures ne le voient pas.
- Le logo ne compte pas dans le quota de stockage.
- Un espace suspendu garde son logo mais ne peut plus le changer.

## Le départ d'un membre

- Il perd les partages qu'il recevait et sort de ses équipes. Les liens qu'il
  avait créés ou renouvelés sont révoqués.
- Si on désigne un membre pour reprendre ses fichiers, tout (corbeille
  comprise) arrive dans un dossier « Files of … » de ce membre.
- Sinon, les fichiers sont conservés mais plus personne n'y a accès.

## Les réglages de l'espace

| Réglage | Par défaut | Possible |
| --- | --- | --- |
| Durée de la corbeille | 30 jours | 1 à 3 650 |
| Versions gardées par fichier | 20 | 1 à 1 000 |
| Âge maximal des versions | 90 jours | 1 à 3 650 |
| Durée maximale d'un lien | 365 jours | 1 à 3 650 |
| Mot de passe obligatoire sur les liens | non | oui / non |
| Lecture par IA (étiquettes et texte des images) | non | oui / non |
| Fichiers lus par l'IA par mois | 500 | 1 à 100 000 |

### La lecture par IA

Elle n'est proposée que si le serveur a un fournisseur d'IA. Une fois activée par
une personne qui gère l'espace, sont envoyés à ce fournisseur : l'aperçu des
images (JPEG, PNG, WebP) et les 5 premières pages des PDF sans texte, et rien
d'autre (ni nom de fichier, ni dossier, ni personne). L'écran indique le
fournisseur, le modèle, le nombre de fichiers lus ce mois-ci et la date de remise
à zéro. Au-delà du nombre mensuel, les fichiers attendent le mois suivant.
Désactiver la lecture arrête tout nouvel envoi ; ce qui a déjà été lu reste.
