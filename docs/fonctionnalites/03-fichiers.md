# Fichiers et dossiers

## À quoi ça sert

Chaque membre a son espace « Mes fichiers », où il range des fichiers dans des
dossiers, comme sur un ordinateur.

## Qui peut faire quoi

| Action | Son propriétaire | Partagé en modification | Partagé en lecture |
| --- | --- | --- | --- |
| Voir et télécharger | oui | oui | oui |
| Créer un dossier, envoyer, renommer, déplacer | oui | oui | non |
| Mettre à la corbeille | oui | oui | non |

Le rôle dans l'espace ne donne aucun droit sur les fichiers des autres membres
(voir [Partage](05-partage.md)).

## Les règles

- Tous les types de fichiers sont acceptés, **95 Mio au plus** par fichier.
  30 envois par minute en régime normal (pointe de 60).
- Les dossiers s'imbriquent sur 16 niveaux au plus. Une opération (déplacer,
  copier, supprimer, restaurer) porte sur 5 000 éléments au plus, et sur 100
  éléments choisis à la fois.
- Deux éléments du même dossier ne peuvent pas avoir le même nom (sans
  distinguer les majuscules). Selon le choix fait, l'opération est refusée ou
  le nouveau venu reçoit un numéro.
- Un nom ne contient ni `/` ni `\`, et « Mes fichiers » ne se renomme pas.
- Déplacer ne change pas le propriétaire ; ce qu'un tiers crée dans un dossier
  partagé appartient au propriétaire du dossier.
- On peut ajouter des étiquettes (20 au plus, 50 caractères chacune), marquer
  des favoris et retrouver ses fichiers récents.

## Les aperçus

Les images (JPEG, PNG, WebP) et la première page des PDF reçoivent une
vignette et un aperçu, ainsi que des recadrages (carré, portrait, story,
paysage) dont on peut choisir le point central.

## Antivirus

Quand la plateforme a un antivirus, chaque envoi est vérifié. Il ne reconnaît
que les menaces connues.

| État du fichier | Qui peut l'ouvrir |
| --- | --- |
| Sain | ceux qui ont accès au fichier |
| En attente de vérification | la seule personne qui l'a envoyé |
| Impossible à vérifier (chiffré, trop gros) | ceux qui ont accès au fichier |
| Menace connue trouvée | personne |

- Un fichier qui contient une menace connue est refusé à l'envoi et n'est pas
  conservé.
- Quand la vérification est indisponible, un membre connecté peut envoyer : le
  fichier reste en attente et sera revérifié. Sans compte (lien, widget) et pour
  une application, l'envoi est refusé.
- Un fichier trouvé infecté après coup reste dans la liste de son propriétaire,
  qui est prévenu et peut le supprimer. Il n'est jamais supprimé à sa place.
- En attendant le verdict, les vignettes, la recherche dans le contenu et les
  étiquettes IA attendent aussi.
- Une copie et une version ont le même état que le contenu qu'elles portent.
- Les fichiers envoyés avant la mise en place de l'antivirus ne sont pas
  vérifiés.
