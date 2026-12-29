# Console de la plateforme

La console sert aux personnes qui exploitent storix, les **opérateurs**. Elle
gère les espaces (ouverture, suspension, offre, quota) sans jamais donner accès
à leur contenu : ni fichiers, ni noms des membres, ni adresses.

Pour toute personne qui n'est pas opérateur, la console n'existe pas (réponse
« introuvable »).

## Les rôles d'opérateur

| Action | Propriétaire | Administrateur | Observateur |
| --- | --- | --- | --- |
| Voir les espaces, les opérateurs et le journal | oui | oui | oui |
| Créer, suspendre, rétablir un espace ; changer son offre ou son quota | oui | oui | non |
| Voir les invitations en attente ; inviter, changer un rôle, retirer un opérateur | oui | non | non |

## Règles

- Le premier opérateur est nommé par un script (`bun run operators:grant`) ; les
  suivants reçoivent une invitation par e-mail.
- Les opérateurs voient la [photo](01-comptes.md) les uns des autres.
- La plateforme garde toujours au moins un propriétaire.
- Les actions sur les opérateurs demandent une connexion récente.
- À la création d'un espace, son propriétaire est un compte qui existe déjà.
  L'opérateur n'en devient pas membre.
- Les offres sont `FREE`, `TEAM` et `BUSINESS`. Ce sont des libellés : le quota
  se règle à part.
- Chaque changement d'un espace est inscrit au journal de la plateforme, qui ne
  contient que des identifiants.

## Consulter

- Les espaces se cherchent par des mots de leur nom ou de leur identifiant
  lisible, dans n'importe quel ordre, sans tenir compte des accents ni des
  majuscules ; la liste indique leur nombre total.
- La fiche d'un espace s'ouvre seule.
- Chaque entrée du journal nomme l'opérateur qui a agi et l'espace ou
  l'opérateur concerné, tant qu'ils existent.

## Espace suspendu

- Tout reste lisible : les membres, les applications et les visiteurs
  d'un lien de partage consultent les fichiers.
- Rien ne s'écrit : envoi, renommage, partage, invitation acceptée, dépôt par un
  lien.
- Rien n'est supprimé : la purge de la corbeille, des versions et du stockage
  ignore l'espace.
- Ses membres voient depuis quand il est suspendu.
- Le rétablissement rouvre les écritures.
